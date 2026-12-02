import { normalizeAssetUrl } from '../../packages/universal-capture/src/image-filter';
import type { LiveOverlayLayerDto, StripOverlayPayload, TranslatedStripPayload } from './types';

function toCanonicalUrl(doc: Document, raw: string | null | undefined): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return trimmed;
  try {
    return normalizeAssetUrl(new URL(trimmed, doc.baseURI || 'https://placeholder.local').href);
  } catch {
    return normalizeAssetUrl(trimmed);
  }
}

function collectImgCandidateKeys(doc: Document, img: HTMLImageElement): string[] {
  const attrs = [
    img.getAttribute('data-wbtoon-original-src'),
    img.currentSrc,
    img.getAttribute('src'),
    img.src,
    img.getAttribute('data-src'),
    img.getAttribute('data-lazy-src'),
    img.getAttribute('data-original'),
    img.getAttribute('data-url'),
  ];
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const raw of attrs) {
    if (!raw) continue;
    const trimmed = raw.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      keys.push(trimmed);
    }
    const canon = toCanonicalUrl(doc, trimmed);
    if (canon && !seen.has(canon)) {
      seen.add(canon);
      keys.push(canon);
    }
  }
  return keys;
}

function indexByUrl<T extends { originalUrl: string }>(doc: Document, items: T[]): Map<string, T> {
  const map = new Map<string, T>();
  for (const item of items) {
    if (!item.originalUrl) continue;
    map.set(item.originalUrl, item);
    const canon = toCanonicalUrl(doc, item.originalUrl);
    if (canon) map.set(canon, item);
  }
  return map;
}

export interface DockHandlers {
  onAutoSweep: () => void;
  onInstantScreen: () => void;
  onTranslate: () => void;
  onToggleMode: () => void;
  onClearOverlay: () => void;
  onOpenLibrary: () => void;
}

export interface DockState {
  statusText: string;
  translating: boolean;
  hasTranslated: boolean;
  hasInstantOverlay: boolean;
  showingTranslated: boolean;
  chapterId: string | null;
  errorText?: string | null;
}

/**
 * Splits strip URLs into a priority opening window (first 3 strips) followed by
 * background chunks of 5 strips so the user reads Turkish panels within seconds.
 */
export function splitProgressiveChunks<T>(items: T[]): T[][] {
  if (items.length === 0) return [];
  if (items.length <= 4) return [items];
  const chunks: T[][] = [items.slice(0, 3)];
  for (let i = 3; i < items.length; i += 5) {
    chunks.push(items.slice(i, i + 5));
  }
  return chunks;
}

/**
 * Finds matching <img> elements in the live DOM and replaces their displayed image
 * in-place with the CSP-safe translated Data URL while preserving original src/srcset.
 */
export function applyTranslatedStripsInPlace(
  doc: Document,
  strips: TranslatedStripPayload[],
  showTranslated = true
): number {
  const withData = strips.filter((s) => Boolean(s.translatedDataUrl));
  if (withData.length === 0) return 0;
  const byUrl = indexByUrl(doc, withData);

  let applied = 0;
  const imgs = Array.from(doc.querySelectorAll('img'));
  for (const img of imgs) {
    const keys = collectImgCandidateKeys(doc, img);
    let origKey = '';
    let match: TranslatedStripPayload | undefined;
    for (const k of keys) {
      const found = byUrl.get(k);
      if (found) {
        origKey = k;
        match = found;
        break;
      }
    }
    if (!match || !match.translatedDataUrl) continue;

    if (!img.hasAttribute('data-wbtoon-original-src')) {
      img.setAttribute('data-wbtoon-original-src', origKey);
      const origSrcset = img.getAttribute('srcset');
      if (origSrcset) img.setAttribute('data-wbtoon-original-srcset', origSrcset);
    }
    img.setAttribute('data-wbtoon-translated-src', match.translatedDataUrl);
    img.setAttribute('data-wbtoon-overlay', showTranslated ? 'translated' : 'original');

    if (showTranslated) {
      img.removeAttribute('srcset');
      img.src = match.translatedDataUrl;
    }
    applied++;
  }
  return applied;
}

/**
 * Toggles every translated <img> and Auto-Sweep / Instant CSS overlay between Original and Turkish.
 */
export function toggleInPlaceTranslations(doc: Document, showTranslated: boolean): number {
  let count = 0;
  const imgs = Array.from(doc.querySelectorAll('img[data-wbtoon-translated-src]'));
  for (const img of imgs) {
    const el = img as HTMLImageElement;
    const origSrc = el.getAttribute('data-wbtoon-original-src');
    const trSrc = el.getAttribute('data-wbtoon-translated-src');
    if (!origSrc || !trSrc) continue;

    if (showTranslated) {
      el.removeAttribute('srcset');
      el.src = trSrc;
      el.setAttribute('data-wbtoon-overlay', 'translated');
    } else {
      el.src = origSrc;
      const origSrcset = el.getAttribute('data-wbtoon-original-srcset');
      if (origSrcset) el.setAttribute('srcset', origSrcset);
      el.setAttribute('data-wbtoon-overlay', 'original');
    }
    count++;
  }

  for (const box of Array.from(doc.querySelectorAll('.wbtoon-strip-overlay-box'))) {
    (box as HTMLElement).style.display = showTranslated ? 'block' : 'none';
    count++;
  }

  const instantLayer = doc.getElementById(INSTANT_LAYER_ID);
  if (instantLayer) {
    instantLayer.style.display = showTranslated ? 'block' : 'none';
    count++;
  }

  return count;
}

const DOCK_HOST_ID = 'wbtoon-ext-dock-host';
const INSTANT_LAYER_ID = 'wbtoon-instant-overlay-layer';

function toTurkishUpper(text: string): string {
  return text.replace(/i/g, 'İ').replace(/ı/g, 'I').toUpperCase();
}

/**
 * Renders fast CSS speech-bubble patches directly over the visible viewport (zero image re-render).
 * Anchored in document coordinates (scrollX/scrollY) so patches stay glued to bubbles while scrolling!
 */
export function renderInstantScreenOverlay(
  doc: Document,
  layers: LiveOverlayLayerDto[],
  imgWidth: number,
  imgHeight: number,
  scrollX = 0,
  scrollY = 0,
  viewportW = 1280,
  viewportH = 720
): number {
  let root = doc.getElementById(INSTANT_LAYER_ID);
  if (!root) {
    root = doc.createElement('div');
    root.id = INSTANT_LAYER_ID;
    root.style.cssText = 'position:absolute;top:0;left:0;width:0;height:0;pointer-events:none;z-index:2147483640;';
    doc.body.appendChild(root);
  }

  const scaleX = imgWidth > 0 ? viewportW / imgWidth : 1;
  const scaleY = imgHeight > 0 ? viewportH / imgHeight : 1;
  let rendered = 0;

  for (const layer of layers) {
    if (!layer.bbox || layer.bbox.length < 4 || !layer.translatedText?.trim()) continue;
    const [bx, by, bw, bh] = layer.bbox;
    const padX = Math.max(6, Math.round(bw * 0.08));
    const padY = Math.max(5, Math.round(bh * 0.08));
    const left = Math.round(scrollX + (bx - padX) * scaleX);
    const top = Math.round(scrollY + (by - padY) * scaleY);
    const width = Math.max(36, Math.round((bw + padX * 2) * scaleX));
    const height = Math.max(24, Math.round((bh + padY * 2) * scaleY));

    const patch = doc.createElement('div');
    patch.className = 'wbtoon-instant-patch';
    patch.setAttribute('data-wbtoon-block', layer.blockId);
    const bgHex = layer.strokeColorHex || '#FFFFFF';
    const fgHex = layer.textColorHex || '#111111';
    const baseFontPx = Math.max(11, Math.min(26, Math.round((layer.fontSize || 18) * scaleY * 0.78)));

    patch.style.cssText = [
      'position:absolute',
      `left:${left}px`,
      `top:${top}px`,
      `width:${width}px`,
      `min-height:${height}px`,
      `background:${bgHex}`,
      `color:${fgHex}`,
      'border-radius:14px',
      'padding:4px 7px',
      'box-sizing:border-box',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'text-align:center',
      'font-family:"Comic Sans MS","Balsamiq Sans","Segoe UI",sans-serif',
      'font-weight:800',
      `font-size:${baseFontPx}px`,
      'line-height:1.15',
      'box-shadow:0 0 8px rgba(0,0,0,0.08)',
      'overflow-wrap:break-word',
      'pointer-events:none',
    ].join(';');

    patch.textContent = toTurkishUpper(layer.translatedText.trim());
    root.appendChild(patch);
    rendered++;
  }
  return rendered;
}

export function clearInstantScreenOverlay(doc: Document): void {
  doc.getElementById(INSTANT_LAYER_ID)?.remove();
  for (const el of Array.from(doc.querySelectorAll('.wbtoon-strip-overlay-box'))) {
    el.remove();
  }
}

/**
 * Mounts percentage-positioned CSS speech-bubble overlays directly onto each <img> strip
 * so Auto-Sweep translates the entire chapter top-to-bottom before the user even scrolls down.
 */
export function applyStripOverlaysInPlace(
  doc: Document,
  strips: StripOverlayPayload[],
  showTranslated = true
): number {
  const byUrl = indexByUrl(doc, strips);
  let appliedStrips = 0;
  const imgs = Array.from(doc.querySelectorAll('img'));

  for (const img of imgs) {
    const keys = collectImgCandidateKeys(doc, img);
    let match: StripOverlayPayload | undefined;
    for (const k of keys) {
      const found = byUrl.get(k);
      if (found) {
        match = found;
        break;
      }
    }
    if (!match || !match.width || !match.height) continue;

    let wrap = img.parentElement as HTMLElement | null;
    if (!wrap || !wrap.classList.contains('wbtoon-img-overlay-wrap')) {
      const created = doc.createElement('div');
      created.className = 'wbtoon-img-overlay-wrap';
      created.style.cssText =
        'position:relative;display:block;width:fit-content;max-width:100%;margin-left:auto;margin-right:auto;line-height:0;';
      img.parentNode?.insertBefore(created, img);
      created.appendChild(img);
      wrap = created;
    }

    wrap.querySelector('.wbtoon-strip-overlay-box')?.remove();
    const box = doc.createElement('div');
    box.className = 'wbtoon-strip-overlay-box';
    box.style.cssText = `position:absolute;inset:0;pointer-events:none;z-index:20;display:${showTranslated ? 'block' : 'none'};`;

    const syncBoxToImg = () => {
      if (!box.isConnected) return;
      if (img.offsetWidth > 0 && img.offsetHeight > 0) {
        box.style.left = `${img.offsetLeft}px`;
        box.style.top = `${img.offsetTop}px`;
        box.style.width = `${img.offsetWidth}px`;
        box.style.height = `${img.offsetHeight}px`;
        box.style.right = 'auto';
        box.style.bottom = 'auto';
      }
    };

    for (const layer of match.layers) {
      if (!layer.bbox || layer.bbox.length < 4 || !layer.translatedText?.trim()) continue;
      const [bx, by, bw, bh] = layer.bbox;
      const padX = Math.max(6, Math.round(bw * 0.08));
      const padY = Math.max(5, Math.round(bh * 0.08));
      const leftPct = Math.max(0, ((bx - padX) / match.width) * 100);
      const topPct = Math.max(0, ((by - padY) / match.height) * 100);
      const widthPct = Math.min(100 - leftPct, ((bw + padX * 2) / match.width) * 100);
      const heightPct = Math.min(100 - topPct, ((bh + padY * 2) / match.height) * 100);

      const patch = doc.createElement('div');
      patch.className = 'wbtoon-instant-patch';
      patch.style.cssText = [
        'position:absolute',
        `left:${leftPct.toFixed(3)}%`,
        `top:${topPct.toFixed(3)}%`,
        `width:${widthPct.toFixed(3)}%`,
        `min-height:${heightPct.toFixed(3)}%`,
        `background:${layer.strokeColorHex || '#FFFFFF'}`,
        `color:${layer.textColorHex || '#111111'}`,
        'border-radius:14px',
        'padding:4px 6px',
        'box-sizing:border-box',
        'display:flex',
        'align-items:center',
        'justify-content:center',
        'text-align:center',
        'font-family:"Comic Sans MS","Balsamiq Sans","Segoe UI",sans-serif',
        'font-weight:800',
        'font-size:clamp(11px, 1.35vw, 22px)',
        'line-height:1.15',
        'overflow-wrap:break-word',
        'pointer-events:none',
      ].join(';');
      patch.textContent = toTurkishUpper(layer.translatedText.trim());
      box.appendChild(patch);
    }

    wrap.appendChild(box);
    syncBoxToImg();
    img.addEventListener('load', syncBoxToImg, { once: true });
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => {
        if (!box.isConnected) {
          ro.disconnect();
          return;
        }
        syncBoxToImg();
      });
      ro.observe(img);
    }
    appliedStrips++;
  }
  return appliedStrips;
}

export function setFloatingDockVisible(doc: Document, visible: boolean): void {
  const host = doc.getElementById(DOCK_HOST_ID);
  if (host) {
    host.style.visibility = visible ? 'visible' : 'hidden';
  }
}

/**
 * Mounts or updates the isolated Shadow DOM 60-30-10 Sharp Retro control dock.
 */
export function upsertFloatingDock(doc: Document, state: DockState, handlers: DockHandlers): HTMLElement {
  let host = doc.getElementById(DOCK_HOST_ID);
  let shadow: ShadowRoot;

  if (!host) {
    host = doc.createElement('div');
    host.id = DOCK_HOST_ID;
    host.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;font-family:system-ui,-apple-system,sans-serif;';
    shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        .dock {
          background: #141210;
          color: #f4efe6;
          border: 2px solid #d94e2a;
          box-shadow: 4px 4px 0 #000;
          padding: 10px 12px;
          display: flex;
          flex-direction: column;
          gap: 8px;
          min-width: 240px;
          max-width: 320px;
          border-radius: 0;
        }
        .head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 0.08em;
          color: #f4efe6;
          border-bottom: 1px solid #332e2a;
          padding-bottom: 6px;
        }
        .badge {
          background: #d94e2a;
          color: #fff;
          padding: 2px 6px;
          font-size: 10px;
        }
        .status {
          font-size: 12px;
          color: #cfc6b8;
          line-height: 1.35;
        }
        .err {
          font-size: 11px;
          color: #ff8a75;
          border-left: 2px solid #d94e2a;
          padding-left: 6px;
        }
        .row {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
        button {
          appearance: none;
          border-radius: 0;
          border: 1px solid #4a433d;
          background: #24201c;
          color: #f4efe6;
          font-size: 11px;
          font-weight: 700;
          padding: 6px 9px;
          cursor: pointer;
          letter-spacing: 0.03em;
        }
        button.primary {
          background: #d94e2a;
          border-color: #d94e2a;
          color: #fff;
        }
        button:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }
      </style>
      <div class="dock" role="region" aria-label="Wbtoon Yerinde Çeviri">
        <div class="head">
          <span>WBTOON AI STUDIO</span>
          <span class="badge" data-role="badge">HAZIR</span>
        </div>
        <div class="status" data-role="status"></div>
        <div class="err" data-role="error" style="display:none"></div>
        <div class="row">
          <button type="button" class="primary" data-action="autosweep">⚡ OTO-HIZLI TÜM SAYFA</button>
          <button type="button" data-action="instant">EKRAN (Alt+T)</button>
          <button type="button" data-action="translate">STÜDYO</button>
          <button type="button" data-action="toggle" style="display:none">ORİJİNAL ↔ TÜRKÇE</button>
          <button type="button" data-action="clear" style="display:none">TEMİZLE</button>
          <button type="button" data-action="library" style="display:none">KÜTÜPHANE</button>
        </div>
      </div>
    `;

    shadow.querySelector('[data-action="autosweep"]')?.addEventListener('click', () => handlers.onAutoSweep());
    shadow.querySelector('[data-action="instant"]')?.addEventListener('click', () => handlers.onInstantScreen());
    shadow.querySelector('[data-action="translate"]')?.addEventListener('click', () => handlers.onTranslate());
    shadow.querySelector('[data-action="toggle"]')?.addEventListener('click', () => handlers.onToggleMode());
    shadow.querySelector('[data-action="clear"]')?.addEventListener('click', () => handlers.onClearOverlay());
    shadow.querySelector('[data-action="library"]')?.addEventListener('click', () => handlers.onOpenLibrary());
    doc.body.appendChild(host);
  } else {
    shadow = host.shadowRoot!;
  }

  const badge = shadow.querySelector('[data-role="badge"]') as HTMLElement | null;
  const statusEl = shadow.querySelector('[data-role="status"]') as HTMLElement | null;
  const errEl = shadow.querySelector('[data-role="error"]') as HTMLElement | null;
  const sweepBtn = shadow.querySelector('[data-action="autosweep"]') as HTMLButtonElement | null;
  const instantBtn = shadow.querySelector('[data-action="instant"]') as HTMLButtonElement | null;
  const trBtn = shadow.querySelector('[data-action="translate"]') as HTMLButtonElement | null;
  const toggleBtn = shadow.querySelector('[data-action="toggle"]') as HTMLButtonElement | null;
  const clearBtn = shadow.querySelector('[data-action="clear"]') as HTMLButtonElement | null;
  const libBtn = shadow.querySelector('[data-action="library"]') as HTMLButtonElement | null;

  if (badge) {
    badge.textContent = state.translating
      ? 'ÇEVRİLİYOR'
      : state.hasInstantOverlay
        ? 'OTO-HIZLI'
        : state.hasTranslated
          ? state.showingTranslated
            ? 'TÜRKÇE'
            : 'ORİJİNAL'
          : 'HAZIR';
  }
  if (statusEl) statusEl.textContent = state.statusText;
  if (errEl) {
    if (state.errorText) {
      errEl.style.display = 'block';
      errEl.textContent = state.errorText;
    } else {
      errEl.style.display = 'none';
      errEl.textContent = '';
    }
  }
  if (sweepBtn) {
    sweepBtn.disabled = state.translating;
    sweepBtn.textContent = state.translating ? 'ÇEVRİLİYOR...' : '⚡ OTO-HIZLI TÜM SAYFA';
  }
  if (instantBtn) {
    instantBtn.disabled = state.translating;
  }
  if (trBtn) {
    trBtn.disabled = state.translating;
  }
  if (toggleBtn) {
    toggleBtn.style.display = state.hasTranslated || state.hasInstantOverlay ? 'inline-block' : 'none';
    toggleBtn.textContent = state.showingTranslated ? 'ORİJİNALE GEÇ' : 'TÜRKÇEYE GEÇ';
  }
  if (clearBtn) {
    clearBtn.style.display = state.hasInstantOverlay ? 'inline-block' : 'none';
  }
  if (libBtn) {
    libBtn.style.display = state.chapterId ? 'inline-block' : 'none';
  }

  return host;
}
