import { DOCUMENT } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';

export type WbtoonThemeMode = 'dark' | 'light';

const THEME_STORAGE_KEY = 'wbtoon.theme';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly doc = inject(DOCUMENT);
  readonly theme = signal<WbtoonThemeMode>(this.readInitialTheme());

  constructor() {
    this.applyTheme(this.theme());
  }

  toggleTheme(): void {
    const next: WbtoonThemeMode = this.theme() === 'dark' ? 'light' : 'dark';
    this.applyTheme(next);
  }

  applyTheme(mode: WbtoonThemeMode): void {
    this.theme.set(mode);
    if (this.doc?.documentElement) {
      this.doc.documentElement.setAttribute('data-theme', mode);
    }
    try {
      globalThis.localStorage?.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      // Ignore storage access errors in restricted environments
    }
  }

  private readInitialTheme(): WbtoonThemeMode {
    try {
      const saved = globalThis.localStorage?.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') {
        return saved;
      }
    } catch {
      // Fallback to default dark theme
    }
    return 'dark';
  }
}
