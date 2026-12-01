/**
 * Heuristic series-page chapter link detector extracting and sorting Chapter 1..N URLs.
 */
export interface DetectedChapterLink {
  url: string;
  title: string;
  chapterNumber: number;
}

const CHAPTER_URL_PATTERN = /(?:chapter|chap|bolum|bölüm|episode|ep|ch)[-_./\s]*(\d+(?:\.\d+)?)/i;
const CHAPTER_TEXT_PATTERN = /(?:chapter|chap|bolum|bölüm|episode|ep|ch|#)\s*(\d+(?:\.\d+)?)/i;
const EXCLUDED_ANCESTOR = 'nav, footer, .social-links, .breadcrumbs';

export function detectChapterLinks(
  doc: Document = document,
  baseUrl = 'https://example.local/',
): DetectedChapterLink[] {
  const anchors = Array.from(doc.querySelectorAll('a[href]'));
  const byUrl = new Map<string, DetectedChapterLink>();

  for (const a of anchors) {
    if (a.closest(EXCLUDED_ANCESTOR)) continue;
    const rawHref = a.getAttribute('href')?.trim() ?? '';
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:') || rawHref.startsWith('mailto:')) {
      continue;
    }

    let resolved: string;
    try {
      resolved = new URL(rawHref, baseUrl).href;
    } catch {
      continue;
    }

    const text = (a.textContent ?? '').replace(/\s+/g, ' ').trim();
    const urlMatch = CHAPTER_URL_PATTERN.exec(resolved);
    const textMatch = CHAPTER_TEXT_PATTERN.exec(text);
    const numStr = urlMatch?.[1] ?? textMatch?.[1];
    if (!numStr) continue;

    const chapterNumber = Number.parseFloat(numStr);
    if (!Number.isFinite(chapterNumber) || chapterNumber < 0) continue;

    if (!byUrl.has(resolved)) {
      byUrl.set(resolved, {
        url: resolved,
        title: text || `Bölüm ${chapterNumber}`,
        chapterNumber,
      });
    }
  }

  return Array.from(byUrl.values()).sort((a, b) => a.chapterNumber - b.chapterNumber);
}
