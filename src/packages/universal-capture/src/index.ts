/**
 * Unified Wbtoon universal-capture entry point shared across Mobile WebView and Desktop WebView2.
 */
import { detectChapterLinks, DetectedChapterLink } from './chapter-link-detector';
import { rankVisibleStrips, RankedStrip } from './dom-ranker';
import { attachElementPicker, buildStableSelectorForElement } from './element-picker';
import { deduplicateByUrl, isValidComicStripCandidate, normalizeAssetUrl } from './image-filter';
import { emitRankedCaptureSnapshot, postToHostBridge, CaptureBridgePayload } from './network-hook';
import { checkSafetyGate, SafetyCheckResult } from './safety-guard';
import { runControlledScrollCapture, ScrollStitchOptions, ScrollStitchResult } from './scroll-stitcher';

export {
  attachElementPicker,
  buildStableSelectorForElement,
  checkSafetyGate,
  deduplicateByUrl,
  detectChapterLinks,
  emitRankedCaptureSnapshot,
  isValidComicStripCandidate,
  normalizeAssetUrl,
  postToHostBridge,
  rankVisibleStrips,
  runControlledScrollCapture,
};

export type {
  CaptureBridgePayload,
  DetectedChapterLink,
  RankedStrip,
  SafetyCheckResult,
  ScrollStitchOptions,
  ScrollStitchResult,
};

const api = {
  checkSafetyGate,
  rankVisibleStrips,
  detectChapterLinks,
  emitRankedCaptureSnapshot,
  runControlledScrollCapture,
  attachElementPicker,
  buildStableSelectorForElement,
};

if (typeof window !== 'undefined') {
  (window as unknown as { WbtoonCapture: typeof api }).WbtoonCapture = api;
}
