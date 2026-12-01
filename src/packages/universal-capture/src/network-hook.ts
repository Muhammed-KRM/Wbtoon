/**
 * Observes page image loads and forwards ordered DOM-ranked payloads to WebView / WebView2 bridges.
 */
import { rankVisibleStrips, RankedStrip } from './dom-ranker';
import { checkSafetyGate, SafetyCheckResult } from './safety-guard';

export interface CaptureBridgePayload {
  type: 'strips_captured' | 'safety_blocked' | 'chapters_detected';
  pageUrl: string;
  safety: SafetyCheckResult;
  strips?: RankedStrip[];
}

export function postToHostBridge(payload: CaptureBridgePayload): boolean {
  const serialized = JSON.stringify(payload);
  const win = window as unknown as {
    WbtoonAndroid?: { postMessage?: (msg: string) => void };
    webkit?: { messageHandlers?: { wbtoon?: { postMessage?: (msg: unknown) => void } } };
    chrome?: { webview?: { postMessage?: (msg: unknown) => void } };
  };

  if (win.WbtoonAndroid?.postMessage) {
    win.WbtoonAndroid.postMessage(serialized);
    return true;
  }
  if (win.webkit?.messageHandlers?.wbtoon?.postMessage) {
    win.webkit.messageHandlers.wbtoon.postMessage(serialized);
    return true;
  }
  if (win.chrome?.webview?.postMessage) {
    win.chrome.webview.postMessage(serialized);
    return true;
  }
  return false;
}

export function emitRankedCaptureSnapshot(customSelector?: string): CaptureBridgePayload {
  const safety = checkSafetyGate(document);
  if (safety.blocked) {
    const blockedPayload: CaptureBridgePayload = {
      type: 'safety_blocked',
      pageUrl: window.location.href,
      safety,
    };
    postToHostBridge(blockedPayload);
    return blockedPayload;
  }

  const strips = rankVisibleStrips(document, customSelector);
  const payload: CaptureBridgePayload = {
    type: 'strips_captured',
    pageUrl: window.location.href,
    safety,
    strips,
  };
  postToHostBridge(payload);
  return payload;
}
