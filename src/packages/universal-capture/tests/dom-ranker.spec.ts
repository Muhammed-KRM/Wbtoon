import { beforeEach, describe, expect, it } from 'vitest';
import { checkSafetyGate, emitRankedCaptureSnapshot, rankVisibleStrips } from '../src';

function attachComicImage(
  parent: HTMLElement,
  src: string,
  top: number,
  width = 800,
  height = 1400,
  extra: { id?: string; className?: string } = {},
): HTMLImageElement {
  const img = document.createElement('img');
  img.src = src;
  if (extra.id) img.id = extra.id;
  if (extra.className) img.className = extra.className;
  Object.defineProperty(img, 'naturalWidth', { value: width });
  Object.defineProperty(img, 'naturalHeight', { value: height });
  img.getBoundingClientRect = () =>
    ({
      top,
      left: 0,
      bottom: top + height,
      right: width,
      width,
      height,
      x: 0,
      y: top,
      toJSON: () => ({}),
    }) as DOMRect;
  parent.appendChild(img);
  return img;
}

describe('DOM visual Y-coordinate ranker & safety guard', () => {
  beforeEach(() => {
    document.body.innerHTML = '<main id="reader"></main>';
    document.title = 'Crazy Demon Chapter 222';
  });

  it('orders lazy-loaded images by visual docTop regardless of DOM/network arrival order', () => {
    const reader = document.getElementById('reader')!;
    // Simulate out-of-order CDN lazy load insertion: page3 -> page1 -> page2
    attachComicImage(reader, 'https://cdn.example/page_003.jpg', 2800);
    attachComicImage(reader, 'https://cdn.example/page_001.jpg', 100);
    attachComicImage(reader, 'https://cdn.example/page_002.jpg', 1500);
    // Ad banner, tiny icon, and duplicate should be filtered out
    attachComicImage(reader, 'https://ads.example/ad-banner.jpg', 50, 728, 90, { className: 'ad-banner' });
    attachComicImage(reader, 'https://cdn.example/avatar.png', 20, 64, 64, { className: 'user-avatar' });
    attachComicImage(reader, 'https://cdn.example/page_001.jpg', 100);

    const ranked = rankVisibleStrips(document, undefined, 400, 0);
    expect(ranked.map((r) => r.src)).toEqual([
      'https://cdn.example/page_001.jpg',
      'https://cdn.example/page_002.jpg',
      'https://cdn.example/page_003.jpg',
    ]);
    expect(ranked.map((r) => r.docTop)).toEqual([500, 1900, 3200]);
  });

  it('immediately halts capture when Cloudflare Turnstile or CAPTCHA is detected', () => {
    const gate = document.createElement('div');
    gate.className = 'cf-turnstile';
    gate.setAttribute('data-sitekey', '0x4AAAAAA');
    document.body.appendChild(gate);

    const safety = checkSafetyGate(document);
    expect(safety.blocked).toBe(true);
    expect(safety.reason).toBe('captcha');

    const snapshot = emitRankedCaptureSnapshot();
    expect(snapshot.type).toBe('safety_blocked');
    expect(snapshot.strips).toBeUndefined();
  });

  it('auto-classifies real chapter pages separately from link-wrapped covers and wide banners', () => {
    const reader = document.getElementById('reader')!;
    attachComicImage(reader, 'https://cdn.example/ch10/01.webp', 100, 800, 1400);
    attachComicImage(reader, 'https://cdn.example/ch10/02.webp', 1500, 800, 1400);
    attachComicImage(reader, 'https://cdn.example/ch10/03.webp', 2900, 800, 1400);

    // Link-wrapped recommended cover card
    const coverLink = document.createElement('a');
    coverLink.href = 'https://example.com/series/other-comic';
    reader.appendChild(coverLink);
    attachComicImage(coverLink, 'https://cdn.example/series/other-thumb.jpg', 4500, 240, 340);

    // Wide horizontal promo strip
    attachComicImage(reader, 'https://cdn.example/join-community.jpg', 4900, 900, 180);

    const ranked = rankVisibleStrips(document, undefined, 0, 0);
    const comicPages = ranked.filter((r) => r.isComicPage);
    const nonPages = ranked.filter((r) => !r.isComicPage);

    expect(comicPages.map((r) => r.src)).toEqual([
      'https://cdn.example/ch10/01.webp',
      'https://cdn.example/ch10/02.webp',
      'https://cdn.example/ch10/03.webp',
    ]);
    expect(nonPages.length).toBe(2);
  });
});
