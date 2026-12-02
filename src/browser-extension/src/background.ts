import type {
  AutoSweepChunkRequestMessage,
  AutoSweepChunkResponseMessage,
  HealthCheckRequestMessage,
  HealthCheckResponseMessage,
  InstantScreenRequestMessage,
  InstantScreenResponseMessage,
  LiveOverlayLayerDto,
  StripOverlayPayload,
  TranslateChunkRequestMessage,
  TranslateChunkResponseMessage,
  TranslatedStripPayload,
} from './types';

declare const chrome: {
  runtime: {
    onMessage: {
      addListener: (
        fn: (
          msg:
            | TranslateChunkRequestMessage
            | HealthCheckRequestMessage
            | InstantScreenRequestMessage
            | AutoSweepChunkRequestMessage,
          sender: { tab?: { windowId?: number } },
          sendResponse: (
            resp:
              | TranslateChunkResponseMessage
              | HealthCheckResponseMessage
              | InstantScreenResponseMessage
              | AutoSweepChunkResponseMessage
          ) => void
        ) => boolean | void
      ) => void;
    };
  };
  tabs?: {
    captureVisibleTab: (
      windowId: number | null,
      options: { format: 'jpeg' | 'png'; quality?: number },
      cb: (dataUrl?: string) => void
    ) => void;
  };
};

interface ApiTranslateResponse {
  chapterId: string;
  pages: Array<{
    pageIndex: number;
    translatedStorageKey: string | null;
    width: number;
    height: number;
  }>;
}

function isAllowedLocalApi(urlStr: string): boolean {
  try {
    const u = new URL(urlStr);
    return (u.protocol === 'http:' || u.protocol === 'https:') && (u.hostname === '127.0.0.1' || u.hostname === 'localhost');
  } catch {
    return false;
  }
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const mime = blob.type || 'image/webp';
  return `data:${mime};base64,${btoa(binary)}`;
}

async function handleHealthCheck(msg: HealthCheckRequestMessage): Promise<HealthCheckResponseMessage> {
  const base = msg.apiBaseUrl.replace(/\/+$/, '');
  if (!isAllowedLocalApi(base)) {
    return { ok: false, error: 'Sadece yerel 127.0.0.1 / localhost API adreslerine izin verilir.' };
  }
  try {
    const resp = await fetch(`${base}/health`, { method: 'GET' });
    if (!resp.ok) return { ok: false, error: `HTTP ${resp.status}` };
    const data = (await resp.json()) as { status?: string; service?: string };
    return { ok: data.status === 'ok', service: data.service ?? 'Wbtoon.Api' };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'API bağlantısı kurulamadı.' };
  }
}

async function handleTranslateChunk(msg: TranslateChunkRequestMessage): Promise<TranslateChunkResponseMessage> {
  const base = msg.apiBaseUrl.replace(/\/+$/, '');
  if (!isAllowedLocalApi(base)) {
    return { ok: false, error: 'Sadece yerel 127.0.0.1 / localhost API adreslerine izin verilir.' };
  }

  try {
    const resp = await fetch(`${base}/api/v1/browser/translate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Wbtoon-Client': 'browser-extension',
      },
      body: JSON.stringify({
        pageUrl: msg.pageUrl,
        imageUrls: msg.imageUrls,
        seriesTitle: msg.seriesTitle,
        chapterNumber: msg.chapterNumber,
        sourceLang: msg.sourceLang,
        targetLang: msg.targetLang,
        profile: msg.profile,
        appendToChapter: msg.appendToChapter ?? false,
        pageIndexOffset: msg.pageIndexOffset ?? 0,
      }),
    });

    if (!resp.ok) {
      let detail = `HTTP ${resp.status}`;
      try {
        const errBody = (await resp.json()) as { error?: string; message?: string };
        detail = errBody.error || errBody.message || detail;
      } catch {
        // ignore JSON parse failure on non-JSON error
      }
      return { ok: false, error: detail };
    }

    const data = (await resp.json()) as ApiTranslateResponse;
    const strips: TranslatedStripPayload[] = await Promise.all(
      data.pages.map(async (page, idx) => {
        const originalUrl = msg.imageUrls[page.pageIndex] ?? msg.imageUrls[idx] ?? '';
        let translatedDataUrl: string | null = null;
        if (page.translatedStorageKey) {
          const encodedKey = page.translatedStorageKey
            .replace(/^\/+/, '')
            .split('/')
            .map((seg) => encodeURIComponent(seg))
            .join('/');
          const imgResp = await fetch(`${base}/api/v1/translate/storage/${encodedKey}`);
          if (imgResp.ok) {
            translatedDataUrl = await blobToDataUrl(await imgResp.blob());
          }
        }
        return {
          originalUrl,
          translatedDataUrl,
          translatedStorageKey: page.translatedStorageKey,
          width: page.width,
          height: page.height,
        };
      })
    );

    return { ok: true, chapterId: data.chapterId, strips };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Yerel API isteği başarısız.' };
  }
}

async function handleInstantScreen(
  msg: InstantScreenRequestMessage,
  windowId?: number
): Promise<InstantScreenResponseMessage> {
  const base = msg.apiBaseUrl.replace(/\/+$/, '');
  if (!isAllowedLocalApi(base)) {
    return { ok: false, error: 'Sadece yerel 127.0.0.1 / localhost API adreslerine izin verilir.' };
  }
  if (!chrome.tabs?.captureVisibleTab) {
    return { ok: false, error: 'Tarayıcı ekran yakalama API desteği bulunamadı.' };
  }

  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      chrome.tabs!.captureVisibleTab(windowId ?? null, { format: 'jpeg', quality: 85 }, (captured) => {
        if (!captured) reject(new Error('Ekran görüntüsü alınamadı (aktif sekme izni gerekli).'));
        else resolve(captured);
      });
    });

    const resp = await fetch(`${base}/api/v1/translate/live`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Wbtoon-Client': 'browser-extension-instant',
      },
      body: JSON.stringify({
        imageBase64: dataUrl,
        sourceLang: msg.sourceLang,
        targetLang: msg.targetLang,
        seriesTitle: msg.seriesTitle,
      }),
    });

    if (!resp.ok) {
      let detail = `HTTP ${resp.status}`;
      try {
        const errBody = (await resp.json()) as { error?: string; message?: string };
        detail = errBody.error || errBody.message || detail;
      } catch {
        // ignore
      }
      return { ok: false, error: detail };
    }

    const data = (await resp.json()) as {
      width: number;
      height: number;
      layers: LiveOverlayLayerDto[];
    };
    return { ok: true, width: data.width, height: data.height, layers: data.layers ?? [] };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Anlık ekran çevirisi başarısız.' };
  }
}

async function handleAutoSweepChunk(msg: AutoSweepChunkRequestMessage): Promise<AutoSweepChunkResponseMessage> {
  const base = msg.apiBaseUrl.replace(/\/+$/, '');
  if (!isAllowedLocalApi(base)) {
    return { ok: false, error: 'Sadece yerel 127.0.0.1 / localhost API adreslerine izin verilir.' };
  }
  try {
    const resp = await fetch(`${base}/api/v1/browser/translate-overlay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Wbtoon-Client': 'browser-extension-autosweep',
      },
      body: JSON.stringify({
        pageUrl: msg.pageUrl,
        imageUrls: msg.imageUrls,
        seriesTitle: msg.seriesTitle,
        sourceLang: msg.sourceLang,
        targetLang: msg.targetLang,
        profile: 'LiveSpeed',
      }),
    });
    if (!resp.ok) {
      let detail = `HTTP ${resp.status}`;
      try {
        const errBody = (await resp.json()) as { error?: string; message?: string };
        detail = errBody.error || errBody.message || detail;
      } catch {
        // ignore
      }
      return { ok: false, error: detail };
    }
    const strips = (await resp.json()) as StripOverlayPayload[];
    return { ok: true, strips };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Oto-hızlı çeviri başarısız.' };
  }
}

if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === 'WBTOON_CHECK_HEALTH') {
      void handleHealthCheck(msg).then(sendResponse);
      return true;
    }
    if (msg.type === 'WBTOON_TRANSLATE_CHUNK') {
      void handleTranslateChunk(msg).then(sendResponse);
      return true;
    }
    if (msg.type === 'WBTOON_INSTANT_SCREEN') {
      void handleInstantScreen(msg, sender?.tab?.windowId).then(sendResponse);
      return true;
    }
    if (msg.type === 'WBTOON_AUTO_SWEEP_CHUNK') {
      void handleAutoSweepChunk(msg).then(sendResponse);
      return true;
    }
    return false;
  });
}
