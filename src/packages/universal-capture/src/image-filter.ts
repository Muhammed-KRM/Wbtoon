/**
 * Filters out ad banners, tiny UI icons, avatars, tracking pixels, and duplicate comic URLs.
 */
export interface FilterCandidate {
  src: string;
  width: number;
  height: number;
  className?: string;
  id?: string;
  inAdContainer?: boolean;
}

const AD_KEYWORDS = /banner|advert|adsense|sponsor|avatar|logo|favicon|badge|emoji|icon|pixel|tracker/i;
const TRACKING_PATH = /doubleclick\.net|googlesyndication|facebook\.com\/tr|analytics/i;

export function normalizeAssetUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:')) return trimmed.slice(0, 128);
  try {
    const parsed = new URL(trimmed, 'https://placeholder.local');
    parsed.hash = '';
    return parsed.href;
  } catch {
    return trimmed;
  }
}

export function isValidComicStripCandidate(c: FilterCandidate): boolean {
  const src = c.src.trim();
  if (!src || src.startsWith('about:')) return false;
  if (c.inAdContainer) return false;
  if (TRACKING_PATH.test(src)) return false;
  if (/\.svg(\?|$)/i.test(src) || src.startsWith('data:image/svg')) return false;

  const meta = `${c.id ?? ''} ${c.className ?? ''}`;
  if (AD_KEYWORDS.test(meta) || AD_KEYWORDS.test(src)) return false;

  const w = Math.max(0, c.width);
  const h = Math.max(0, c.height);
  if (w < 180 || h < 120) return false;
  if (w * h < 24_000) return false;

  return true;
}

export function deduplicateByUrl<T extends { normalizedUrl: string }>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (!item.normalizedUrl || seen.has(item.normalizedUrl)) continue;
    seen.add(item.normalizedUrl);
    out.push(item);
  }
  return out;
}
