import { checkSafetyGate, rankVisibleStrips } from '../../packages/universal-capture/src/index';
import {
  applyStripOverlaysInPlace,
  applyTranslatedStripsInPlace,
  clearInstantScreenOverlay,
  renderInstantScreenOverlay,
  setFloatingDockVisible,
  splitProgressiveChunks,
  toggleInPlaceTranslations,
  upsertFloatingDock,
} from './overlay';
import {
  AutoSweepChunkRequestMessage,
  AutoSweepChunkResponseMessage,
  ContentCommandMessage,
  ContentStatusResponse,
  DEFAULT_EXTENSION_SETTINGS,
  ExtensionSettings,
  InstantScreenRequestMessage,
  InstantScreenResponseMessage,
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
  hasInstantOverlay: boolean;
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
  hasInstantOverlay: false,
  showingTranslated: true,
  chapterId: null,
  message: '⚡ Ekranı Çevir (1-3 sn, Alt+T) veya Tam Bölüm seç.',
  errorText: null,
  settings: { ...DEFAULT_EXTENSION_SETTINGS },
};

function inferSeriesAndChapterFromPage(): { seriesTitle: string; chapterNumber: number } {
  const rawTitle = (document.title || 'Webtoon Seri').replace(/\s*[-|•].*$/, '').trim();
  const chMatch = (location.pathname + ' ' + document.title).match(/(?:chapter|ch|bolum|bölüm)[\/\-_\s]*(\d+)/i);
  const chapterNumber = chMatch ? Math.max(1, parseInt(chMatch[1], 10)) : 1;
  return { seriesTitle: rawTitle || 'Webtoon Seri', chapterNumber };
}

function sendBackgroundMessage<TRes>(
  payload: TranslateChunkRequestMessage | InstantScreenRequestMessage | AutoSweepChunkRequestMessage
): Promise<TRes> {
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
      hasInstantOverlay: runtimeState.hasInstantOverlay,
      showingTranslated: runtimeState.showingTranslated,
      chapterId: runtimeState.chapterId,
      errorText: runtimeState.errorText,
    },
    {
      onAutoSweep: () => void runAutoSweepTranslation(),
      onInstantScreen: () => void runInstantScreenTranslation(),
      onTranslate: () => void runInPlaceTranslation(),
      onToggleMode: () => toggleDisplayMode(),
      onClearOverlay: () => {
        clearInstantScreenOverlay(document);
        runtimeState.hasInstantOverlay = false;
        runtimeState.message = 'Anlık ekran katmanı temizlendi.';
        renderDock();
      },
      onOpenLibrary: () => {
        if (!runtimeState.chapterId) return;
        const base = runtimeState.settings.webAppUrl.replace(/\/+$/, '');
        window.open(`${base}/reader/${runtimeState.chapterId}`, '_blank', 'noopener,noreferrer');
      },
    }
  );
}

export async function runAutoSweepTranslation(
  overrideSettings?: Partial<ExtensionSettings>
): Promise<ContentStatusResponse> {
  if (runtimeState.state === 'translating') return snapshotStatus();
  if (overrideSettings) {
    runtimeState.settings = { ...runtimeState.settings, ...overrideSettings };
  }

  const safety = checkSafetyGate(document);
  if (safety.blocked) {
    runtimeState.state = 'blocked';
    runtimeState.errorText = safety.detail || 'Güvenlik doğrulama kapısı algılandı.';
    runtimeState.message = 'Önce doğrulamayı tamamla, sonra tekrar dene.';
    renderDock();
    return snapshotStatus();
  }

  const ranked = rankVisibleStrips(document);
  const comicStrips = ranked.filter((s) => s.isComicPage);
  const targets = comicStrips.length > 0 ? comicStrips : ranked;
  const imageUrls = targets.map((s) => s.src);
  if (imageUrls.length === 0) {
    runtimeState.state = 'error';
    runtimeState.errorText = 'Bu sayfada çevrilebilir çizgi roman şeridi bulunamadı.';
    runtimeState.message = 'Bölüm sayfasına girdikten sonra tekrar dene.';
    renderDock();
    return snapshotStatus();
  }

  const inferred = inferSeriesAndChapterFromPage();
  const seriesTitle = runtimeState.settings.seriesTitle.trim() || inferred.seriesTitle;

  runtimeState.state = 'translating';
  runtimeState.totalPages = imageUrls.length;
  runtimeState.translatedPages = 0;
  runtimeState.showingTranslated = true;
  runtimeState.errorText = null;
  runtimeState.message = `⚡ Oto-Hızlı Mod: ${imageUrls.length} sayfa yukarıdan aşağıya taranıyor...`;
  renderDock();

  // Fast micro-chunks: first 2 strips for instant top-of-page reading, then 3 strips each.
  const chunks: string[][] = [];
  if (imageUrls.length <= 2) {
    chunks.push(imageUrls);
  } else {
    chunks.push(imageUrls.slice(0, 2));
    for (let i = 2; i < imageUrls.length; i += 3) {
      chunks.push(imageUrls.slice(i, i + 3));
    }
  }

  try {
    for (let i = 0; i < chunks.length; i++) {
      const resp = await sendBackgroundMessage<AutoSweepChunkResponseMessage>({
        type: 'WBTOON_AUTO_SWEEP_CHUNK',
        apiBaseUrl: runtimeState.settings.apiBaseUrl,
        pageUrl: location.href,
        imageUrls: chunks[i],
        seriesTitle,
        sourceLang: runtimeState.settings.sourceLang,
        targetLang: runtimeState.settings.targetLang,
      });

      if (!resp.ok || !resp.strips) {
        if (i === 0) throw new Error(resp.error || 'Oto-hızlı çeviri hatası.');
        runtimeState.errorText = `Paket #${i + 1} atlandı: ${resp.error || 'Hata'}`;
        renderDock();
        continue;
      }

      applyStripOverlaysInPlace(document, resp.strips, runtimeState.showingTranslated);
      runtimeState.hasInstantOverlay = true;
      runtimeState.translatedPages += resp.strips.length;
      runtimeState.message =
        runtimeState.translatedPages < runtimeState.totalPages
          ? `⚡ Oto-Hızlı: ${runtimeState.translatedPages} / ${runtimeState.totalPages} sayfa hazır (aşağı kaydırabilirsin)...`
          : `⚡ Tamamlandı! ${runtimeState.translatedPages} / ${runtimeState.totalPages} sayfa anında çevrildi.`;
      renderDock();
    }
    runtimeState.state = 'ready';
    renderDock();
  } catch (err) {
    runtimeState.state = 'error';
    runtimeState.errorText = err instanceof Error ? err.message : 'Oto-hızlı çeviri başarısız.';
    runtimeState.message = 'Yerel Wbtoon API (127.0.0.1:5301) çalışıyor mu kontrol et.';
    renderDock();
  }

  return snapshotStatus();
}

export async function runInstantScreenTranslation(
  overrideSettings?: Partial<ExtensionSettings>
): Promise<ContentStatusResponse> {
  if (runtimeState.state === 'translating') return snapshotStatus();
  if (overrideSettings) {
    runtimeState.settings = { ...runtimeState.settings, ...overrideSettings };
  }

  const safety = checkSafetyGate(document);
  if (safety.blocked) {
    runtimeState.state = 'blocked';
    runtimeState.errorText = safety.detail || 'Güvenlik doğrulama kapısı algılandı.';
    runtimeState.message = 'Önce doğrulamayı tamamla, sonra tekrar dene.';
    renderDock();
    return snapshotStatus();
  }

  runtimeState.state = 'translating';
  runtimeState.errorText = null;
  runtimeState.message = '⚡ Ekrandaki balonlar hızlıca çevriliyor...';
  renderDock();

  const sx = window.scrollX;
  const sy = window.scrollY;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const inferred = inferSeriesAndChapterFromPage();

  try {
    setFloatingDockVisible(document, false);
    await new Promise((r) => setTimeout(r, 40));
    const resp = await sendBackgroundMessage<InstantScreenResponseMessage>({
      type: 'WBTOON_INSTANT_SCREEN',
      apiBaseUrl: runtimeState.settings.apiBaseUrl,
      sourceLang: runtimeState.settings.sourceLang,
      targetLang: runtimeState.settings.targetLang,
      seriesTitle: runtimeState.settings.seriesTitle.trim() || inferred.seriesTitle,
    });
    setFloatingDockVisible(document, true);

    if (!resp.ok || !resp.layers) {
      throw new Error(resp.error || 'Anlık ekran çevirisi başarısız.');
    }

    const count = renderInstantScreenOverlay(
      document,
      resp.layers,
      resp.width || vw,
      resp.height || vh,
      sx,
      sy,
      vw,
      vh
    );
    runtimeState.hasInstantOverlay = count > 0 || runtimeState.hasInstantOverlay;
    runtimeState.state = 'ready';
    runtimeState.message =
      count > 0
        ? `⚡ ${count} balon anında Türkçeleştirildi! Kaydırıp tekrar Alt+T basabilirsin.`
        : 'Bu ekranda konuşma balonu bulunamadı; biraz kaydırıp tekrar dene.';
    renderDock();
  } catch (err) {
    setFloatingDockVisible(document, true);
    runtimeState.state = 'error';
    runtimeState.errorText = err instanceof Error ? err.message : 'Anlık ekran çevirisi başarısız.';
    runtimeState.message = 'Yerel Wbtoon API (127.0.0.1:5301) çalışıyor mu kontrol et.';
    renderDock();
  }

  return snapshotStatus();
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
        appendToChapter: i > 0,
        pageIndexOffset: runtimeState.translatedPages,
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
    if (msg.type === 'WBTOON_CLEAR_OVERLAY') {
      clearInstantScreenOverlay(document);
      runtimeState.hasInstantOverlay = false;
      runtimeState.message = 'Anlık ekran katmanı temizlendi.';
      renderDock();
      sendResponse(snapshotStatus());
      return false;
    }
    if (msg.type === 'WBTOON_AUTO_SWEEP_CMD') {
      void runAutoSweepTranslation(msg.settings).then((status) => sendResponse(status));
      return true;
    }
    if (msg.type === 'WBTOON_INSTANT_SCREEN_CMD') {
      void runInstantScreenTranslation(msg.settings).then((status) => sendResponse(status));
      return true;
    }
    if (msg.type === 'WBTOON_START_TRANSLATE') {
      void runInPlaceTranslation(msg.settings).then((status) => sendResponse(status));
      return true;
    }
    return false;
  });

  window.addEventListener('keydown', (ev) => {
    if (ev.altKey && !ev.ctrlKey && !ev.metaKey && ev.key.toLowerCase() === 't') {
      ev.preventDefault();
      void runInstantScreenTranslation();
    }
  });
}
