import { Injectable, computed, inject, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';

export interface RouteFlowMeta {
  title: string;
  breadcrumb: string;
  ergonomics: 'MOBİL & MASAÜSTÜ' | 'MOBİL OKUYUCU' | 'MASAÜSTÜ İSTASYON';
  hint: string;
}

const ROUTE_META_MAP: Array<{ prefix: string; meta: RouteFlowMeta }> = [
  {
    prefix: '/home',
    meta: {
      title: 'Görev Merkezi',
      breadcrumb: 'ANA MERKEZ // GÖREV SEÇİMİ',
      ergonomics: 'MOBİL & MASAÜSTÜ',
      hint: 'Başlamak için aşağıdan yapmak istediğin görevi seç.',
    },
  },
  {
    prefix: '/studio',
    meta: {
      title: 'Çeviri Stüdyosu',
      breadcrumb: 'ANA MERKEZ > DOSYA ÇEVİRİ STÜDYOSU',
      ergonomics: 'MOBİL & MASAÜSTÜ',
      hint: 'Sayfa görsellerini seç ve tek tıkla Türkçeye çevir.',
    },
  },
  {
    prefix: '/browser',
    meta: {
      title: 'Tarayıcı & Yakalama',
      breadcrumb: 'ANA MERKEZ > GÖMÜLÜ TARAYICI & KUYRUK',
      ergonomics: 'MOBİL & MASAÜSTÜ',
      hint: 'Webtoon sitesine git, bölümü yakala veya seriyi kuyruğa ekle.',
    },
  },
  {
    prefix: '/reader',
    meta: {
      title: 'Webtoon Okuyucu',
      breadcrumb: 'ANA MERKEZ > KÜTÜPHANE > DİKEY OKUYUCU',
      ergonomics: 'MOBİL OKUYUCU',
      hint: 'Üstteki mod ikonlarıyla Türkçe/Orijinal/Yan Yana görünümü değiştir.',
    },
  },
  {
    prefix: '/library',
    meta: {
      title: 'Kütüphane',
      breadcrumb: 'ANA MERKEZ > KÜTÜPHANE',
      ergonomics: 'MOBİL OKUYUCU',
      hint: 'Okumak istediğin çevrilmiş bölüme tıkla.',
    },
  },
  {
    prefix: '/glossary',
    meta: {
      title: 'Sözlük & Depolama',
      breadcrumb: 'ANA MERKEZ > SERİ SÖZLÜĞÜ & DEPOLAMA',
      ergonomics: 'MASAÜSTÜ İSTASYON',
      hint: 'Seriye özel kilitli terimleri ve 3-yönlü kayıt hedefini yönet.',
    },
  },
  {
    prefix: '/queue',
    meta: {
      title: 'Kuyruk & İşler',
      breadcrumb: 'ANA MERKEZ > İŞ KUYRUĞU & HEARTBEAT',
      ergonomics: 'MASAÜSTÜ İSTASYON',
      hint: 'Çoklu bölüm indirme kuyruğunu ve zombi iş kurtarmayı izle.',
    },
  },
  {
    prefix: '/screen-translate',
    meta: {
      title: 'Ekran Çevirici',
      breadcrumb: 'ANA MERKEZ > WGC & ŞEFFAF OVERLAY',
      ergonomics: 'MASAÜSTÜ İSTASYON',
      hint: 'Kısayol ve şeffaf ekran çevirici (WGC) ayarlarını test et.',
    },
  },
  {
    prefix: '/settings',
    meta: {
      title: 'AI & Proxy Ayarları',
      breadcrumb: 'ANA MERKEZ > 6 AŞAMALI MODEL & PROXY',
      ergonomics: 'MASAÜSTÜ İSTASYON',
      hint: 'Proxy/Gemini anahtarlarını ve 6 aşamalı modelleri düzenle.',
    },
  },
  {
    prefix: '/diagnostics',
    meta: {
      title: 'DB Log & Trace',
      breadcrumb: 'ANA MERKEZ > VERİTABANI TRACE KONSOLU',
      ergonomics: 'MASAÜSTÜ İSTASYON',
      hint: 'Her fonksiyon adımının süresini, VRAM kullanımını ve hataları denetle.',
    },
  },
];

@Injectable({ providedIn: 'root' })
export class NavigationFlowService {
  private readonly router = inject(Router);
  private readonly historyStack = signal<string[]>([]);
  readonly currentUrl = signal<string>('/home');
  readonly hoveredHint = signal<string>('Hazır. Sol veya alt kare ikonların üzerine gelerek ne yaptığını gör.');

  readonly currentMeta = computed<RouteFlowMeta>(() => {
    const url = this.currentUrl();
    const hit = ROUTE_META_MAP.find((entry) => url.startsWith(entry.prefix));
    return hit?.meta ?? ROUTE_META_MAP[0].meta;
  });

  readonly canGoBack = computed(() => {
    return this.historyStack().length > 1 || !this.currentUrl().startsWith('/home');
  });

  constructor() {
    this.router.events
      .pipe(filter((ev): ev is NavigationEnd => ev instanceof NavigationEnd))
      .subscribe((ev) => {
        const clean = ev.urlAfterRedirects || '/home';
        this.currentUrl.set(clean);
        this.hoveredHint.set(this.currentMeta().hint);
        this.historyStack.update((stack) => {
          if (stack[stack.length - 1] === clean) return stack;
          return [...stack.slice(-19), clean];
        });
      });
  }

  setHint(hint: string): void {
    this.hoveredHint.set(hint);
  }

  resetHint(): void {
    this.hoveredHint.set(this.currentMeta().hint);
  }

  goBack(fallbackUrl = '/home'): void {
    const stack = this.historyStack();
    if (stack.length > 1) {
      const nextStack = stack.slice(0, stack.length - 1);
      const target = nextStack[nextStack.length - 1] ?? fallbackUrl;
      this.historyStack.set(nextStack);
      void this.router.navigateByUrl(target);
      return;
    }
    void this.router.navigateByUrl(fallbackUrl);
  }
}
