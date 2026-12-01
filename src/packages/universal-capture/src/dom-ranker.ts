/**
 * Ranks comic panels strictly by visual document position (rect.top + scrollY, rect.left + scrollX)
 * rather than network arrival order, preventing scrambled pages under CDN lazy loading.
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
}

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
    el.closest('header, nav, footer, aside, [id*="ad-"], [class*="ad-banner"], [class*="comments"], #disqus_thread'),
  );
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

  const raw: RankedStrip[] = [];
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
        orderIndex: 0,
        src,
        normalizedUrl: normalizeAssetUrl(src),
        docTop: Math.round(rect.top + sy),
        docLeft: Math.round(rect.left + sx),
        width: Math.round(w),
        height: Math.round(h),
        tagName: 'IMG',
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
        orderIndex: 0,
        src: dataUrl,
        normalizedUrl: `canvas:${Math.round(rect.top + sy)}:${w}x${h}`,
        docTop: Math.round(rect.top + sy),
        docLeft: Math.round(rect.left + sx),
        width: Math.round(w),
        height: Math.round(h),
        tagName: 'CANVAS',
      });
    }
  }

  raw.sort((a, b) => (a.docTop !== b.docTop ? a.docTop - b.docTop : a.docLeft - b.docLeft));
  const unique = deduplicateByUrl(raw);
  return unique.map((item, index) => ({ ...item, orderIndex: index }));
}
