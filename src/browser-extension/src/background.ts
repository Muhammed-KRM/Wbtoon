import type {
  HealthCheckRequestMessage,
  HealthCheckResponseMessage,
  TranslateChunkRequestMessage,
  TranslateChunkResponseMessage,
  TranslatedStripPayload,
} from './types';

declare const chrome: {
  runtime: {
    onMessage: {
      addListener: (
        fn: (
          msg: TranslateChunkRequestMessage | HealthCheckRequestMessage,
          sender: unknown,
          sendResponse: (resp: TranslateChunkResponseMessage | HealthCheckResponseMessage) => void
        ) => boolean | void
      ) => void;
    };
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

if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === 'WBTOON_CHECK_HEALTH') {
      void handleHealthCheck(msg).then(sendResponse);
      return true;
    }
    if (msg.type === 'WBTOON_TRANSLATE_CHUNK') {
      void handleTranslateChunk(msg).then(sendResponse);
      return true;
    }
    return false;
  });
}
