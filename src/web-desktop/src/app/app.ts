import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiClientService } from './core/services/api-client.service';
import { NavigationFlowService } from './core/services/navigation-flow.service';
import { ThemeService } from './core/services/theme.service';

export interface NavRailItem {
  route: string;
  shortTag: string;
  label: string;
  tip: string;
  iconClass: string;
  group: 'primary' | 'tools';
}

@Component({
  imports: [CommonModule, RouterOutlet, RouterLink, RouterLinkActive],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App implements OnInit {
  readonly apiClient = inject(ApiClientService);
  readonly navFlow = inject(NavigationFlowService);
  readonly themeService = inject(ThemeService);

  readonly title = signal('Wbtoon AI Studio');
  readonly apiOnline = signal<boolean | null>(null);
  readonly toolsOpen = signal(false);

  readonly navItems: NavRailItem[] = [
    {
      route: '/home',
      shortTag: 'BAŞLA',
      label: 'Görev Merkezi',
      tip: 'Başlangıç Merkezi — Ne Yapmak İstiyorsun?',
      iconClass: 'ri-home-4-line',
      group: 'primary',
    },
    {
      route: '/studio',
      shortTag: 'ÇEVİR',
      label: 'Çeviri Stüdyosu',
      tip: 'Dosya Çevir — Görselleri Yükle ve Türkçeye Çevir',
      iconClass: 'ri-translate-2',
      group: 'primary',
    },
    {
      route: '/browser',
      shortTag: 'SİTEDEN',
      label: 'Tarayıcı & Yakalama',
      tip: 'Siteden İndir — Webtoon Sitesinden Bölüm Yakala',
      iconClass: 'ri-compass-3-line',
      group: 'primary',
    },
    {
      route: '/library',
      shortTag: 'OKU',
      label: 'Kütüphane',
      tip: 'Kütüphane — Çevrilmiş Bölümleri Oku',
      iconClass: 'ri-book-open-line',
      group: 'primary',
    },
    {
      route: '/glossary',
      shortTag: 'SÖZLÜK',
      label: 'Sözlük & Depolama',
      tip: 'Seri Sözlüğü & 3-Yönlü Depo (Masaüstü)',
      iconClass: 'ri-book-marked-line',
      group: 'tools',
    },
    {
      route: '/queue',
      shortTag: 'KUYRUK',
      label: 'Kuyruk & İşler',
      tip: 'Toplu İş & İndirme Kuyruğu (Masaüstü)',
      iconClass: 'ri-list-check-2',
      group: 'tools',
    },
    {
      route: '/screen-translate',
      shortTag: 'EKRAN',
      label: 'Ekran Çevirici (WGC)',
      tip: 'Bağımsız Yüzen Ekran Çevirici & Şeffaf Overlay',
      iconClass: 'ri-screenshot-2-line',
      group: 'tools',
    },
    {
      route: '/settings',
      shortTag: 'AYAR',
      label: 'AI & Proxy Ayarları',
      tip: '6 Aşamalı AI Model & Proxy (Masaüstü)',
      iconClass: 'ri-equalizer-line',
      group: 'tools',
    },
    {
      route: '/diagnostics',
      shortTag: 'LOG',
      label: 'DB Log & Trace',
      tip: 'Veritabanı Trace & Hata Konsolu (Masaüstü)',
      iconClass: 'ri-terminal-box-line',
      group: 'tools',
    },
  ];

  readonly primaryNavItems = this.navItems.filter((item) => item.group === 'primary');
  readonly toolNavItems = this.navItems.filter((item) => item.group === 'tools');

  readonly isToolRouteActive = computed(() => {
    const url = this.navFlow.currentUrl();
    return this.toolNavItems.some((item) => url.startsWith(item.route));
  });

  readonly showToolsMenu = computed(() => this.toolsOpen() || this.isToolRouteActive());

  ngOnInit(): void {
    void this.pingBackend();
  }

  toggleTools(): void {
    this.toolsOpen.update((v) => !v);
  }

  closeTools(): void {
    this.toolsOpen.set(false);
  }

  async pingBackend(): Promise<void> {
    try {
      const res = await firstValueFrom(this.apiClient.checkHealth());
      this.apiOnline.set(res.status === 'ok');
    } catch {
      this.apiOnline.set(false);
    }
  }
}
