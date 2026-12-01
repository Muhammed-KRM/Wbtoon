/**
 * Controlled lazy-load auto-scroller with safety-guard halt before every step.
 */
import { rankVisibleStrips, RankedStrip } from './dom-ranker';
import { checkSafetyGate, SafetyCheckResult } from './safety-guard';

export interface ScrollStitchOptions {
  stepPx?: number;
  maxSteps?: number;
  settleDelayMs?: number;
  customSelector?: string;
}

export interface ScrollStitchResult {
  haltedBySafety: boolean;
  safety: SafetyCheckResult;
  strips: RankedStrip[];
}

export async function runControlledScrollCapture(
  options: ScrollStitchOptions = {},
  doc: Document = document,
): Promise<ScrollStitchResult> {
  const stepPx = Math.max(200, options.stepPx ?? 720);
  const maxSteps = Math.max(1, options.maxSteps ?? 40);
  const delay = Math.max(10, options.settleDelayMs ?? 120);
  const win = doc.defaultView;

  const collected = new Map<string, RankedStrip>();
  for (let step = 0; step < maxSteps; step++) {
    const safety = checkSafetyGate(doc);
    if (safety.blocked) {
      return {
        haltedBySafety: true,
        safety,
        strips: Array.from(collected.values()).sort((a, b) => a.docTop - b.docTop),
      };
    }

    for (const item of rankVisibleStrips(doc, options.customSelector)) {
      if (!collected.has(item.normalizedUrl)) {
        collected.set(item.normalizedUrl, item);
      }
    }

    if (!win) break;
    const prevY = win.scrollY;
    win.scrollBy(0, stepPx);
    await new Promise((resolve) => setTimeout(resolve, delay));
    if (win.scrollY === prevY) break;
  }

  const ranked = Array.from(collected.values())
    .sort((a, b) => (a.docTop !== b.docTop ? a.docTop - b.docTop : a.docLeft - b.docLeft))
    .map((s, idx) => ({ ...s, orderIndex: idx }));

  return {
    haltedBySafety: false,
    safety: { blocked: false, reason: 'none', detail: 'ok' },
    strips: ranked,
  };
}
