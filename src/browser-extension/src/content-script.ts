import { checkSafetyGate, rankVisibleStrips } from '../../packages/universal-capture/src/index';
import {
  applyTranslatedStripsInPlace,
  splitProgressiveChunks,
  toggleInPlaceTranslations,
  upsertFloatingDock,
} from './overlay';
import {
  ContentCommandMessage,
  ContentStatusResponse,
  DEFAULT_EXTENSION_SETTINGS,
  ExtensionSettings,
  TranslateChunkRequestMessage,
  TranslateChunkResponseMessage,
} from './types';

declare const chrome: {
  runtime: {
    sendMessage: (msg: unknown, cb?: (resp: unknown) => void) => void;
    onMessage: {
      addListener: (
        fn: (msg: ContentCommandMessage, sender: unknown, sendResponse: (r: ContentStatusResponse) => void) => boolean | void
      ) => void;
    };
  };
  storage?: {
    local: {
      get: (defaults: Partial<ExtensionSettings>, cb: (res: Partial<ExtensionSettings>) => void) => void;
    };
  };
};

interface RuntimeState {
  state: ContentStatusResponse['state'];
  totalPages: number;
  translatedPages: number;
  showingTranslated: boolean;
  chapterId: string | null;
  message: string;
  errorText: string | null;
  settings: ExtensionSettings;
}

const runtimeState: RuntimeState = {
  state: 'idle',
  totalPages: 0,
  translatedPages: 0,
  showingTranslated: true,
  chapterId: null,
  message: 'Bölümü yerinde Türkçeye çevirmek için butona bas.',
  errorText: null,
  settings: { ...DEFAULT_EXTENSION_SETTINGS },
};

function inferSeriesAndChapterFromPage(): { seriesTitle: string; chapterNumber: number } {
  const rawTitle = (document.title || 'Webtoon Seri').replace(/\s*[-|•].*$/, '').trim();
  const chMatch = (location.pathname + ' ' + document.title).match(/(?:chapter|ch|bolum|bölüm)[\/\-_\s]*(\d+)/i);
  const chapterNumber = chMatch ? Math.max(1, parseInt(chMatch[1], 10)) : 1;
  return { seriesTitle: rawTitle || 'Webtoon Seri', chapterNumber };
}

function sendBackgroundMessage<TRes>(payload: TranslateChunkRequestMessage): Promise<TRes> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(payload, (resp) => {
      if (!resp) {
        reject(new Error('Wbtoon arka plan servisi yanıt vermedi.'));
        return;
      }
      resolve(resp as TRes);
    });
  });
}

function renderDock(): void {
  upsertFloatingDock(
    document,
    {
      statusText: runtimeState.message,
      translating: runtimeState.state === 'translating',
      hasTranslated: runtimeState.translatedPages > 0,
      showingTranslated: runtimeState.showingTranslated,
      chapterId: runtimeState.chapterId,
      errorText: runtimeState.errorText,
    },
    {
      onTranslate: () => void runInPlaceTranslation(),
      onToggleMode: () => toggleDisplayMode(),
      onOpenLibrary: () => {
        if (!runtimeState.chapterId) return;
        const base = runtimeState.settings.webAppUrl.replace(/\/+$/, '');
        window.open(`${base}/reader/${runtimeState.chapterId}`, '_blank', 'noopener,noreferrer');
      },
    }
  );
}

export function toggleDisplayMode(): ContentStatusResponse {
  runtimeState.showingTranslated = !runtimeState.showingTranslated;
  toggleInPlaceTranslations(document, runtimeState.showingTranslated);
  runtimeState.message = runtimeState.showingTranslated
    ? `Türkçe çeviri gösteriliyor (${runtimeState.translatedPages}/${runtimeState.totalPages} sayfa).`
    : `Orijinal görseller gösteriliyor (${runtimeState.translatedPages}/${runtimeState.totalPages} sayfa).`;
  renderDock();
  return snapshotStatus();
}

export async function runInPlaceTranslation(overrideSettings?: Partial<ExtensionSettings>): Promise<ContentStatusResponse> {
  if (runtimeState.state === 'translating') return snapshotStatus();
  if (overrideSettings) {
    runtimeState.settings = { ...runtimeState.settings, ...overrideSettings };
  }

  // 1. Mandatory safety gate check (never bypass CAPTCHA / Cloudflare Turnstile).
  const safety = checkSafetyGate(document);
  if (safety.blocked) {
    runtimeState.state = 'blocked';
    runtimeState.errorText = safety.detail || 'Güvenlik doğrulama kapısı algılandı; yakalama durduruldu.';
    runtimeState.message = 'Önce doğrulamayı tarayıcıda kendin tamamla, sonra tekrar dene.';
    renderDock();
    return snapshotStatus();
  }

  // 2. Rank visible comic strips using shared @wbtoon/universal-capture engine.
  const ranked = rankVisibleStrips(document);
  const comicStrips = ranked.filter((s) => s.isComicPage);
  const targets = comicStrips.length > 0 ? comicStrips : ranked;
  const imageUrls = targets.map((s) => s.src);

  if (imageUrls.length === 0) {
    runtimeState.state = 'error';
    runtimeState.errorText = 'Bu sayfada çevrilebilir çizgi roman şeridi bulunamadı.';
    runtimeState.message = 'Bölüm sayfasına girip aşağı kaydırdıktan sonra tekrar dene.';
    renderDock();
    return snapshotStatus();
  }

  const inferred = inferSeriesAndChapterFromPage();
  const seriesTitle = runtimeState.settings.seriesTitle.trim() || inferred.seriesTitle;
  const chapterNumber = runtimeState.settings.chapterNumber || inferred.chapterNumber;

  runtimeState.state = 'translating';
  runtimeState.totalPages = imageUrls.length;
  runtimeState.translatedPages = 0;
  runtimeState.showingTranslated = true;
  runtimeState.errorText = null;
  runtimeState.message = `${imageUrls.length} sayfa bulundu. İlk 3 sayfa öncelikli çevriliyor...`;
  renderDock();

  const chunks = splitProgressiveChunks(imageUrls);
  try {
    for (let i = 0; i < chunks.length; i++) {
      const chunkUrls = chunks[i];
      const resp = await sendBackgroundMessage<TranslateChunkResponseMessage>({
        type: 'WBTOON_TRANSLATE_CHUNK',
        apiBaseUrl: runtimeState.settings.apiBaseUrl,
        pageUrl: location.href,
        imageUrls: chunkUrls,
        seriesTitle,
        chapterNumber,
        sourceLang: runtimeState.settings.sourceLang,
        targetLang: runtimeState.settings.targetLang,
        profile: runtimeState.settings.profile,
      });

      if (!resp.ok || !resp.strips) {
        if (i === 0) {
          throw new Error(resp.error || 'Çeviri sunucusu hata döndürdü.');
        }
        runtimeState.errorText = `Paket #${i + 1} atlandı: ${resp.error || 'Sunucu hatası'}`;
        renderDock();
        continue;
      }

      if (resp.chapterId && !runtimeState.chapterId) {
        runtimeState.chapterId = resp.chapterId;
      }
      applyTranslatedStripsInPlace(document, resp.strips, runtimeState.showingTranslated);
      runtimeState.translatedPages += resp.strips.length;
      runtimeState.message =
        runtimeState.translatedPages < runtimeState.totalPages
          ? `Canlı akış: ${runtimeState.translatedPages} / ${runtimeState.totalPages} sayfa Türkçeleştirildi...`
          : `Tamamlandı! ${runtimeState.translatedPages} / ${runtimeState.totalPages} sayfa yerinde Türkçeleştirildi.`;
      renderDock();
    }

    runtimeState.state = 'ready';
    renderDock();
  } catch (err) {
    runtimeState.state = 'error';
    runtimeState.errorText = err instanceof Error ? err.message : 'Yerinde çeviri başarısız oldu.';
    runtimeState.message = 'Yerel Wbtoon API (127.0.0.1:5301) çalışıyor mu kontrol et.';
    renderDock();
  }

  return snapshotStatus();
}

function snapshotStatus(): ContentStatusResponse {
  return {
    ok: runtimeState.state !== 'error' && runtimeState.state !== 'blocked',
    state: runtimeState.state,
    totalPages: runtimeState.totalPages,
    translatedPages: runtimeState.translatedPages,
    showingTranslated: runtimeState.showingTranslated,
    chapterId: runtimeState.chapterId,
    message: runtimeState.errorText || runtimeState.message,
  };
}

const g = window as unknown as { __wbtoonExtInitialized?: boolean };
if (typeof window !== 'undefined' && typeof chrome !== 'undefined' && chrome.runtime && !g.__wbtoonExtInitialized) {
  g.__wbtoonExtInitialized = true;
  chrome.storage?.local.get(DEFAULT_EXTENSION_SETTINGS, (saved) => {
    runtimeState.settings = { ...DEFAULT_EXTENSION_SETTINGS, ...saved };
    renderDock();
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === 'WBTOON_GET_STATUS') {
      sendResponse(snapshotStatus());
      return false;
    }
    if (msg.type === 'WBTOON_TOGGLE_MODE') {
      sendResponse(toggleDisplayMode());
      return false;
    }
    if (msg.type === 'WBTOON_START_TRANSLATE') {
      void runInPlaceTranslation(msg.settings).then((status) => sendResponse(status));
      return true;
    }
    return false;
  });
}
