import { describe, expect, it, vi } from 'vitest';
import { checkSafetyGate, rankVisibleStrips } from '../../packages/universal-capture/src/index';
import {
  applyStripOverlaysInPlace,
  applyTranslatedStripsInPlace,
  clearInstantScreenOverlay,
  renderInstantScreenOverlay,
  splitProgressiveChunks,
  toggleInPlaceTranslations,
  upsertFloatingDock,
} from '../src/overlay';

describe('Wbtoon Manifest V3 Browser Extension', () => {
  it('splits strip URLs into progressive chunks (3 first + 5 each)', () => {
    expect(splitProgressiveChunks(['a', 'b', 'c'])).toEqual([['a', 'b', 'c']]);
    const urls = Array.from({ length: 12 }, (_, i) => `https://cdn.example.com/p${i + 1}.webp`);
    const chunks = splitProgressiveChunks(urls);
    expect(chunks.map((c) => c.length)).toEqual([3, 5, 4]);
    expect(chunks.flat()).toEqual(urls);
  });

  it('blocks capture when Cloudflare Turnstile / CAPTCHA safety gate is present', () => {
    document.body.innerHTML = `
      <div class="cf-turnstile" data-sitekey="abc"></div>
      <p>Verify you are human</p>
    `;
    const result = checkSafetyGate(document);
    expect(result.blocked).toBe(true);
    expect(result.reason).toBe('captcha');
    expect(result.detail).toBeTruthy();
  });

  it('replaces translated comic images in-place and toggles Original <-> Turkish cleanly', () => {
    document.body.innerHTML = `
      <main>
        <img id="p1" src="https://cdn.example.com/ch350/01.webp" srcset="https://cdn.example.com/ch350/01.webp 1x" />
        <img id="p2" src="https://cdn.example.com/ch350/02.webp" />
      </main>
    `;

    const applied = applyTranslatedStripsInPlace(document, [
      {
        originalUrl: 'https://cdn.example.com/ch350/01.webp',
        translatedDataUrl: 'data:image/webp;base64,VFIx',
        translatedStorageKey: 'series/1/p1.webp',
        width: 800,
        height: 2400,
      },
      {
        originalUrl: 'https://cdn.example.com/ch350/02.webp',
        translatedDataUrl: 'data:image/webp;base64,VFIy',
        translatedStorageKey: 'series/1/p2.webp',
        width: 800,
        height: 2400,
      },
    ]);

    expect(applied).toBe(2);
    const img1 = document.getElementById('p1') as HTMLImageElement;
    expect(img1.src).toBe('data:image/webp;base64,VFIx');
    expect(img1.getAttribute('data-wbtoon-overlay')).toBe('translated');
    expect(img1.getAttribute('srcset')).toBeNull();

    // Toggle back to Original
    toggleInPlaceTranslations(document, false);
    expect(img1.src).toBe('https://cdn.example.com/ch350/01.webp');
    expect(img1.getAttribute('data-wbtoon-overlay')).toBe('original');
    expect(img1.getAttribute('srcset')).toBe('https://cdn.example.com/ch350/01.webp 1x');

    // Toggle back to Turkish
    toggleInPlaceTranslations(document, true);
    expect(img1.src).toBe('data:image/webp;base64,VFIx');
  });

  it('mounts isolated Shadow DOM floating dock and fires action callbacks', () => {
    document.body.innerHTML = '';
    const onAutoSweep = vi.fn();
    const onInstantScreen = vi.fn();
    const onTranslate = vi.fn();
    const onToggleMode = vi.fn();
    const onClearOverlay = vi.fn();
    const onOpenLibrary = vi.fn();

    const host = upsertFloatingDock(
      document,
      {
        statusText: '3 / 22 sayfa Türkçeleştirildi',
        translating: false,
        hasTranslated: true,
        hasInstantOverlay: true,
        showingTranslated: true,
        chapterId: 'ch-350',
      },
      { onAutoSweep, onInstantScreen, onTranslate, onToggleMode, onClearOverlay, onOpenLibrary }
    );

    expect(host.shadowRoot).toBeTruthy();
    const shadow = host.shadowRoot!;
    (shadow.querySelector('[data-action="autosweep"]') as HTMLButtonElement).click();
    (shadow.querySelector('[data-action="instant"]') as HTMLButtonElement).click();
    (shadow.querySelector('[data-action="translate"]') as HTMLButtonElement).click();
    (shadow.querySelector('[data-action="toggle"]') as HTMLButtonElement).click();
    (shadow.querySelector('[data-action="clear"]') as HTMLButtonElement).click();
    (shadow.querySelector('[data-action="library"]') as HTMLButtonElement).click();

    expect(onAutoSweep).toHaveBeenCalledTimes(1);
    expect(onInstantScreen).toHaveBeenCalledTimes(1);
    expect(onTranslate).toHaveBeenCalledTimes(1);
    expect(onToggleMode).toHaveBeenCalledTimes(1);
    expect(onClearOverlay).toHaveBeenCalledTimes(1);
    expect(onOpenLibrary).toHaveBeenCalledTimes(1);
  });

  it('renders and clears Instant Screen CSS bubble overlays scaled to viewport', () => {
    document.body.innerHTML = '';
    const count = renderInstantScreenOverlay(
      document,
      [
        {
          blockId: 'b1',
          bbox: [200, 100, 300, 120],
          sourceText: "HUH? WHAT'S THIS?",
          translatedText: 'Ha? Bu da ne?',
          fontSize: 22,
          textColorHex: '#111111',
          strokeColorHex: '#FFFFFF',
        },
      ],
      1280,
      720,
      0,
      400,
      1280,
      720
    );
    expect(count).toBe(1);
    const patch = document.querySelector('.wbtoon-instant-patch') as HTMLDivElement;
    expect(patch).toBeTruthy();
    expect(patch.textContent).toBe('HA? BU DA NE?');

    clearInstantScreenOverlay(document);
    expect(document.querySelector('.wbtoon-instant-patch')).toBeNull();
  });

  it('mounts percentage-positioned Auto-Sweep strip overlays on <img> and clears them cleanly', () => {
    document.body.innerHTML = `
      <main>
        <img id="s1" src="https://cdn.example.com/ch1/01.webp" />
      </main>
    `;

    const applied = applyStripOverlaysInPlace(document, [
      {
        originalUrl: 'https://cdn.example.com/ch1/01.webp',
        width: 800,
        height: 2000,
        cacheHit: false,
        layers: [
          {
            blockId: 'b1',
            bbox: [100, 200, 240, 120],
            sourceText: 'STOP RIGHT THERE!',
            translatedText: 'Orada dur!',
            fontSize: 20,
            textColorHex: '#111111',
            strokeColorHex: '#FFFFFF',
          },
        ],
      },
    ]);

    expect(applied).toBe(1);
    const wrap = document.querySelector('.wbtoon-img-overlay-wrap') as HTMLDivElement;
    expect(wrap).toBeTruthy();
    const patch = wrap.querySelector('.wbtoon-instant-patch') as HTMLDivElement;
    expect(patch).toBeTruthy();
    expect(patch.textContent).toBe('ORADA DUR!');
    expect(patch.style.left).toContain('%');

    clearInstantScreenOverlay(document);
    expect(document.querySelector('.wbtoon-strip-overlay-box')).toBeNull();
  });

  it('matches lazy data-src images in applyStripOverlaysInPlace and toggles Auto-Sweep visibility', () => {
    document.body.innerHTML = `
      <main>
        <img id="lazy1" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" data-src="https://cdn.example.com/ch1/02.webp" />
      </main>
    `;

    const applied = applyStripOverlaysInPlace(document, [
      {
        originalUrl: 'https://cdn.example.com/ch1/02.webp',
        width: 800,
        height: 2000,
        cacheHit: false,
        layers: [
          {
            blockId: 'b2',
            bbox: [100, 1400, 240, 120],
            sourceText: 'LOOK OUT!',
            translatedText: 'Dikkat et!',
            fontSize: 20,
            textColorHex: '#111111',
            strokeColorHex: '#FFFFFF',
          },
        ],
      },
    ]);

    expect(applied).toBe(1);
    const box = document.querySelector('.wbtoon-strip-overlay-box') as HTMLDivElement;
    expect(box).toBeTruthy();
    expect(box.style.display).toBe('block');

    const toggledOff = toggleInPlaceTranslations(document, false);
    expect(toggledOff).toBe(1);
    expect(box.style.display).toBe('none');

    const toggledOn = toggleInPlaceTranslations(document, true);
    expect(toggledOn).toBe(1);
    expect(box.style.display).toBe('block');
  });

  it('ranks comic strips via shared universal-capture engine', () => {
    document.body.innerHTML = `
      <div class="reader">
        <img src="https://cdn.example.com/ch350/01.webp" width="800" height="2400" />
        <img src="https://cdn.example.com/ch350/02.webp" width="800" height="2400" />
      </div>
    `;
    for (const [i, img] of Array.from(document.querySelectorAll('img')).entries()) {
      Object.defineProperty(img, 'naturalWidth', { value: 800, configurable: true });
      Object.defineProperty(img, 'naturalHeight', { value: 2400, configurable: true });
      img.getBoundingClientRect = () =>
        ({ top: i * 2400, bottom: (i + 1) * 2400, left: 0, right: 800, width: 800, height: 2400 } as DOMRect);
    }

    const ranked = rankVisibleStrips(document);
    expect(ranked.length).toBe(2);
    expect(ranked.every((r) => r.isComicPage)).toBe(true);
  });
});
