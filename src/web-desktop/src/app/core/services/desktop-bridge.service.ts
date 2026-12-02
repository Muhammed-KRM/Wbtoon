import { Injectable } from '@angular/core';

export interface TauriCaptureStrip {
  orderIndex: number;
  src: string;
  normalizedUrl: string;
  docTop: number;
  docLeft: number;
  width: number;
  height: number;
  tagName: string;
  isComicPage?: boolean;
  classificationReason?: string | null;
}

export interface TauriCaptureBridgePayload {
  type: string;
  pageUrl: string;
  safety: { blocked: boolean; reason: string; detail: string };
  strips: TauriCaptureStrip[];
}

interface TauriGlobalHandle {
  core?: {
    invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
  event?: {
    listen: <T>(event: string, handler: (event: { payload: T }) => void) => Promise<() => void>;
  };
}

@Injectable({ providedIn: 'root' })
export class DesktopBridgeService {
  private getTauri(): TauriGlobalHandle | null {
    if (typeof window === 'undefined') return null;
    const w = window as unknown as {
      __TAURI__?: TauriGlobalHandle;
      __TAURI_INTERNALS__?: {
        invoke?: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
      };
    };
    if (w.__TAURI__?.core?.invoke) return w.__TAURI__;
    if (w.__TAURI_INTERNALS__?.invoke) {
      return {
        core: { invoke: w.__TAURI_INTERNALS__.invoke },
      };
    }
    return null;
  }

  isTauriDesktop(): boolean {
    return this.getTauri() !== null;
  }

  async openEmbeddedWebview(
    url: string,
    x: number,
    y: number,
    width: number,
    height: number
  ): Promise<string> {
    const tauri = this.getTauri();
    if (!tauri?.core) throw new Error('Tauri desktop shell is not active.');
    return tauri.core.invoke<string>('wb_webview_open', { url, x, y, width, height });
  }

  async updateBounds(x: number, y: number, width: number, height: number): Promise<void> {
    const tauri = this.getTauri();
    if (!tauri?.core) return;
    await tauri.core.invoke('wb_webview_bounds', { x, y, width, height });
  }

  async navigateEmbeddedWebview(url: string): Promise<string> {
    const tauri = this.getTauri();
    if (!tauri?.core) throw new Error('Tauri desktop shell is not active.');
    return tauri.core.invoke<string>('wb_webview_navigate', { url });
  }

  async historyAction(action: 'back' | 'forward' | 'reload'): Promise<void> {
    const tauri = this.getTauri();
    if (!tauri?.core) return;
    await tauri.core.invoke('wb_webview_history', { action });
  }

  async setVisibility(visible: boolean): Promise<void> {
    const tauri = this.getTauri();
    if (!tauri?.core) return;
    await tauri.core.invoke('wb_webview_visibility', { visible });
  }

  async captureEmbeddedWebview(): Promise<TauriCaptureBridgePayload> {
    const tauri = this.getTauri();
    if (!tauri?.core) throw new Error('Tauri desktop shell is not active.');
    return tauri.core.invoke<TauriCaptureBridgePayload>('wb_webview_capture');
  }

  async closeEmbeddedWebview(): Promise<void> {
    const tauri = this.getTauri();
    if (!tauri?.core) return;
    await tauri.core.invoke('wb_webview_close');
  }

  async listen<T>(eventName: string, handler: (payload: T) => void): Promise<() => void> {
    const tauri = this.getTauri();
    if (!tauri?.event?.listen) return () => {};
    return tauri.event.listen<T>(eventName, (ev) => handler(ev.payload));
  }
}
