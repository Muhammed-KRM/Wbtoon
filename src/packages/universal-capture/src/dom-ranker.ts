/**
 * Ranks comic panels strictly by visual document position (rect.top + scrollY, rect.left + scrollX)
 * and automatically classifies real comic chapter pages vs covers/ads/recommendations using
 * DOM context + dominant reader width clustering.
 */
import { deduplicateByUrl, isValidComicStripCandidate, normalizeAssetUrl } from './image-filter';

export interface RankedStrip {
  orderIndex: number;
  src: string;
  normalizedUrl: string;
  docTop: number;
  docLeft: number;
  width: number;
  height: number;
  tagName: 'IMG' | 'CANVAS';
  isComicPage?: boolean;
  classificationReason?: string;
}

const NON_PAGE_HINTS =
  /thumb|cover|promo|discord|ko-fi|patreon|widget|avatar|logo|icon|badge|sponsor|recommend|related|card/i;

function resolveImgSource(el: HTMLImageElement): string {
  return (
    el.currentSrc ||
    el.getAttribute('data-src') ||
    el.getAttribute('data-lazy-src') ||
    el.getAttribute('data-original') ||
    el.src ||
    ''
  ).trim();
}

function isInsideExcludedContainer(el: Element): boolean {
  return Boolean(
    el.closest(
      'header, nav, footer, aside, [id*="ad-"], [class*="ad-banner"], [class*="comments"], #disqus_thread, [class*="sidebar"], [class*="recommend"], [class*="related"]',
    ),
  );
}

function isWrappedInNavigationLink(el: Element): boolean {
  const anchor = el.closest('a[href]');
  if (!anchor) return false;
  const href = (anchor.getAttribute('href') || '').trim();
  if (!href || href.startsWith('#') || href.startsWith('javascript:')) return false;
  return true;
}

function classifyComicPages(items: { strip: RankedStrip; meta: string; wrappedInLink: boolean }[]): RankedStrip[] {
  // Compute dominant reader column width weighted by vertical height among clean large candidates
  const widthBuckets = new Map<number, number>();
  for (const entry of items) {
    const { strip, meta, wrappedInLink } = entry;
    if (wrappedInLink || NON_PAGE_HINTS.test(meta) || NON_PAGE_HINTS.test(strip.src)) continue;
    const aspect = strip.width / Math.max(1, strip.height);
    if (aspect > 2.4 && strip.height < 360) continue;
    if (strip.width >= 300 && strip.height >= 250) {
      const bucket = Math.round(strip.width / 60) * 60;
      widthBuckets.set(bucket, (widthBuckets.get(bucket) ?? 0) + strip.height);
    }
  }

  let dominantWidth = 0;
  let bestScore = 0;
  for (const [bucketWidth, totalHeight] of widthBuckets.entries()) {
    if (totalHeight > bestScore) {
      bestScore = totalHeight;
      dominantWidth = bucketWidth;
    }
  }

  return items.map(({ strip, meta, wrappedInLink }) => {
    if (wrappedInLink) {
      return { ...strip, isComicPage: false, classificationReason: 'Bağlantı / Kapak' };
    }
    if (NON_PAGE_HINTS.test(meta) || NON_PAGE_HINTS.test(strip.src)) {
      return { ...strip, isComicPage: false, classificationReason: 'Kapak / Öneri' };
    }
    const aspect = strip.width / Math.max(1, strip.height);
    if (aspect > 2.4 && strip.height < 360) {
      return { ...strip, isComicPage: false, classificationReason: 'Yatay Banner' };
    }

    const matchesDominant =
      dominantWidth > 0 && Math.abs(strip.width - dominantWidth) <= Math.max(110, dominantWidth * 0.18);
    const isTallComicStrip = strip.width >= 360 && strip.height / Math.max(1, strip.width) >= 1.1;
    const isStandardMangaPage = strip.width >= 500 && strip.height >= 500;

    if (matchesDominant || isTallComicStrip || isStandardMangaPage) {
      return { ...strip, isComicPage: true, classificationReason: 'Bölüm Sayfası' };
    }

    return { ...strip, isComicPage: false, classificationReason: 'Diğer Görsel' };
  });
}

export function rankVisibleStrips(
  doc: Document = document,
  customSelector?: string,
  scrollYOffset?: number,
  scrollXOffset?: number,
): RankedStrip[] {
  const sy = scrollYOffset ?? doc.defaultView?.scrollY ?? 0;
  const sx = scrollXOffset ?? doc.defaultView?.scrollX ?? 0;
  const selector = customSelector && customSelector.trim().length > 0 ? customSelector : 'img, canvas';
  const nodes = Array.from(doc.querySelectorAll(selector));

  const raw: { strip: RankedStrip; meta: string; wrappedInLink: boolean }[] = [];
  for (const node of nodes) {
    if (isInsideExcludedContainer(node)) continue;

    const rect = node.getBoundingClientRect();
    if (node instanceof HTMLImageElement) {
      const src = resolveImgSource(node);
      const w = node.naturalWidth > 0 ? node.naturalWidth : rect.width;
      const h = node.naturalHeight > 0 ? node.naturalHeight : rect.height;
      if (
        !isValidComicStripCandidate({
          src,
          width: w,
          height: h,
          className: node.className,
          id: node.id,
        })
      ) {
        continue;
      }
      raw.push({
        strip: {
          orderIndex: 0,
          src,
          normalizedUrl: normalizeAssetUrl(src),
          docTop: Math.round(rect.top + sy),
          docLeft: Math.round(rect.left + sx),
          width: Math.round(w),
          height: Math.round(h),
          tagName: 'IMG',
        },
        meta: `${node.id} ${node.className} ${node.alt}`,
        wrappedInLink: isWrappedInNavigationLink(node),
      });
    } else if (node instanceof HTMLCanvasElement) {
      const w = node.width > 0 ? node.width : rect.width;
      const h = node.height > 0 ? node.height : rect.height;
      if (w < 180 || h < 120 || w * h < 24_000) continue;
      let dataUrl = '';
      try {
        dataUrl = node.toDataURL('image/png');
      } catch {
        continue;
      }
      raw.push({
        strip: {
          orderIndex: 0,
          src: dataUrl,
          normalizedUrl: `canvas:${Math.round(rect.top + sy)}:${w}x${h}`,
          docTop: Math.round(rect.top + sy),
          docLeft: Math.round(rect.left + sx),
          width: Math.round(w),
          height: Math.round(h),
          tagName: 'CANVAS',
        },
        meta: `${node.id} ${node.className}`,
        wrappedInLink: isWrappedInNavigationLink(node),
      });
    }
  }

  raw.sort((a, b) =>
    a.strip.docTop !== b.strip.docTop ? a.strip.docTop - b.strip.docTop : a.strip.docLeft - b.strip.docLeft,
  );

  const classified = classifyComicPages(raw);
  const unique = deduplicateByUrl(classified);
  return unique.map((item, index) => ({ ...item, orderIndex: index }));
}
