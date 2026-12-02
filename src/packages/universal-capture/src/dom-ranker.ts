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

const PLACEHOLDER_SRC_RE =
  /^data:image\/(gif|svg\+xml)|\/(?:placeholder|loading|spinner|spacer|blank|pixel|empty)\b/i;

const AD_OR_TRACKING_SRC_RE =
  /banner|advert|adsense|sponsor|avatar|logo|favicon|badge|emoji|icon|pixel|tracker|doubleclick\.net|googlesyndication|facebook\.com\/tr|analytics/i;

function isPlaceholderSrc(src: string): boolean {
  const trimmed = src.trim();
  if (!trimmed || trimmed.startsWith('about:')) return true;
  return PLACEHOLDER_SRC_RE.test(trimmed);
}

function toAbsoluteUrl(raw: string, baseUri: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return trimmed;
  try {
    return new URL(trimmed, baseUri || 'https://placeholder.local').href;
  } catch {
    return trimmed;
  }
}

export function resolveImgSource(el: HTMLImageElement, baseUri?: string): string {
  const effectiveBase = baseUri || el.ownerDocument?.baseURI || 'https://placeholder.local';
  const lazyAttr = (
    el.getAttribute('data-src') ||
    el.getAttribute('data-lazy-src') ||
    el.getAttribute('data-original') ||
    el.getAttribute('data-url') ||
    ''
  ).trim();
  const activeSrc = (el.currentSrc || el.getAttribute('src') || el.src || '').trim();

  if (lazyAttr && (isPlaceholderSrc(activeSrc) || !activeSrc)) {
    return toAbsoluteUrl(lazyAttr, effectiveBase);
  }
  if (!isPlaceholderSrc(activeSrc)) {
    return toAbsoluteUrl(activeSrc, effectiveBase);
  }
  if (lazyAttr) {
    return toAbsoluteUrl(lazyAttr, effectiveBase);
  }
  return '';
}

function hasExplicitLazyAttribute(el: HTMLImageElement): boolean {
  const loading = (el.getAttribute('loading') || '').trim().toLowerCase();
  return (
    loading === 'lazy' ||
    Boolean(
      el.getAttribute('data-src') ||
      el.getAttribute('data-lazy-src') ||
      el.getAttribute('data-original') ||
      el.getAttribute('data-url'),
    )
  );
}

function getUrlDirectoryPrefix(urlStr: string): string {
  try {
    const u = new URL(urlStr);
    const slashIdx = u.pathname.lastIndexOf('/');
    const dir = slashIdx >= 0 ? u.pathname.slice(0, slashIdx + 1) : '/';
    return `${u.origin}${dir}`;
  } catch {
    return '';
  }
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

interface CandidateEntry {
  strip: RankedStrip;
  meta: string;
  wrappedInLink: boolean;
  isLazyUnloaded: boolean;
  hasLazyAttr: boolean;
  parentEl: Element | null;
  grandParentEl: Element | null;
  domIndex: number;
}

function classifyComicPages(items: CandidateEntry[]): RankedStrip[] {
  // Compute dominant reader column width weighted by vertical height among clean large candidates
  const widthBuckets = new Map<number, number>();
  for (const entry of items) {
    const { strip, meta, wrappedInLink, isLazyUnloaded } = entry;
    if (isLazyUnloaded) continue;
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

  const comicParents = new Set<Element>();
  const comicUrlPrefixes = new Set<string>();

  const firstPass = items.map((entry) => {
    const { strip, meta, wrappedInLink, isLazyUnloaded } = entry;
    if (wrappedInLink) {
      return { entry, isComicPage: false, reason: 'Bağlantı / Kapak' };
    }
    if (NON_PAGE_HINTS.test(meta) || NON_PAGE_HINTS.test(strip.src)) {
      return { entry, isComicPage: false, reason: 'Kapak / Öneri' };
    }
    if (isLazyUnloaded) {
      return { entry, isComicPage: false, reason: 'Lazy Beklemede' };
    }
    const aspect = strip.width / Math.max(1, strip.height);
    if (aspect > 2.4 && strip.height < 360) {
      return { entry, isComicPage: false, reason: 'Yatay Banner' };
    }

    const matchesDominant =
      dominantWidth > 0 && Math.abs(strip.width - dominantWidth) <= Math.max(110, dominantWidth * 0.18);
    const isTallComicStrip = strip.width >= 360 && strip.height / Math.max(1, strip.width) >= 1.1;
    const isStandardMangaPage = strip.width >= 500 && strip.height >= 500;

    if (matchesDominant || isTallComicStrip || isStandardMangaPage) {
      if (entry.parentEl) comicParents.add(entry.parentEl);
      if (entry.grandParentEl) comicParents.add(entry.grandParentEl);
      const prefix = getUrlDirectoryPrefix(strip.normalizedUrl);
      if (prefix) comicUrlPrefixes.add(prefix);
      return { entry, isComicPage: true, reason: 'Bölüm Sayfası' };
    }

    return { entry, isComicPage: false, reason: 'Diğer Görsel' };
  });

  return firstPass.map(({ entry, isComicPage, reason }) => {
    if (isComicPage || !entry.isLazyUnloaded || entry.wrappedInLink) {
      return { ...entry.strip, isComicPage, classificationReason: reason };
    }
    if (NON_PAGE_HINTS.test(entry.meta) || NON_PAGE_HINTS.test(entry.strip.src)) {
      return { ...entry.strip, isComicPage: false, classificationReason: reason };
    }

    const sharesParent =
      (entry.parentEl && comicParents.has(entry.parentEl)) ||
      (entry.grandParentEl && comicParents.has(entry.grandParentEl));
    const prefix = getUrlDirectoryPrefix(entry.strip.normalizedUrl);
    const sharesPrefix = Boolean(prefix && comicUrlPrefixes.has(prefix));

    if (sharesParent || sharesPrefix || entry.hasLazyAttr) {
      return { ...entry.strip, isComicPage: true, classificationReason: 'Bölüm Sayfası (Lazy)' };
    }

    return { ...entry.strip, isComicPage: false, classificationReason: 'Diğer Görsel' };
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
  const baseUri = doc.baseURI || 'https://placeholder.local';
  const selector = customSelector && customSelector.trim().length > 0 ? customSelector : 'img, canvas';
  const nodes = Array.from(doc.querySelectorAll(selector));

  const raw: CandidateEntry[] = [];
  for (let domIndex = 0; domIndex < nodes.length; domIndex++) {
    const node = nodes[domIndex];
    if (isInsideExcludedContainer(node)) continue;

    const rect = node.getBoundingClientRect();
    if (node instanceof HTMLImageElement) {
      const src = resolveImgSource(node, baseUri);
      if (!src || isPlaceholderSrc(src) || /\.svg(\?|$)/i.test(src)) continue;

      const meta = `${node.id} ${node.className} ${node.alt}`;
      const w = node.naturalWidth > 0 ? node.naturalWidth : rect.width;
      const h = node.naturalHeight > 0 ? node.naturalHeight : rect.height;
      const hasLazyAttr = hasExplicitLazyAttribute(node);
      const isLazyUnloaded = node.naturalWidth === 0 || !node.complete;
      const wrappedInLink = isWrappedInNavigationLink(node);

      if (isLazyUnloaded && (w < 180 || h < 120)) {
        if (wrappedInLink || AD_OR_TRACKING_SRC_RE.test(meta) || AD_OR_TRACKING_SRC_RE.test(src)) {
          continue;
        }
        const hasSiblingLoadedComic = Boolean(
          node.parentElement &&
          Array.from(node.parentElement.querySelectorAll('img')).some(
            (sib) => sib !== node && sib.naturalWidth >= 300 && sib.naturalHeight >= 250,
          ),
        );
        if (!hasLazyAttr && rect.width < 180 && !hasSiblingLoadedComic) {
          continue;
        }
      } else if (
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
        meta,
        wrappedInLink,
        isLazyUnloaded: isLazyUnloaded && (w < 180 || h < 120),
        hasLazyAttr,
        parentEl: node.parentElement,
        grandParentEl: node.parentElement?.parentElement ?? null,
        domIndex,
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
        isLazyUnloaded: false,
        hasLazyAttr: false,
        parentEl: node.parentElement,
        grandParentEl: node.parentElement?.parentElement ?? null,
        domIndex,
      });
    }
  }

  raw.sort((a, b) =>
    a.strip.docTop !== b.strip.docTop
      ? a.strip.docTop - b.strip.docTop
      : a.strip.docLeft !== b.strip.docLeft
        ? a.strip.docLeft - b.strip.docLeft
        : a.domIndex - b.domIndex,
  );

  const classified = classifyComicPages(raw);
  const unique = deduplicateByUrl(classified);
  return unique.map((item, index) => ({ ...item, orderIndex: index }));
}
