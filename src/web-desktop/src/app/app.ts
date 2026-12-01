import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiClientService } from './core/services/api-client.service';
import { NavigationFlowService } from './core/services/navigation-flow.service';

export interface NavRailItem {
  route: string;
  label: string;
  tip: string;
  iconClass: string;
  mobilePrimary: boolean;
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
  readonly title = signal('Wbtoon AI Studio');
  readonly apiOnline = signal<boolean | null>(null);
  readonly mobileToolsOpen = signal(false);

  readonly navItems: NavRailItem[] = [
    {
      route: '/home',
      label: 'Görev Merkezi',
      tip: 'Başlangıç // Ne Yapmak İstiyorsun?',
      iconClass: 'ri-home-4-line',
      mobilePrimary: true,
    },
    {
      route: '/studio',
      label: 'Çeviri Stüdyosu',
      tip: 'Çeviri Stüdyosu (Sayfa / Dosya Çevir)',
      iconClass: 'ri-translate-2',
      mobilePrimary: true,
    },
    {
      route: '/browser',
      label: 'Tarayıcı & Yakalama',
      tip: 'Tarayıcı & Yakalama (Webtoon Siteleri)',
      iconClass: 'ri-compass-3-line',
      mobilePrimary: true,
    },
    {
      route: '/library',
      label: 'Kütüphane',
      tip: 'Kütüphane & Dikey Okuyucu',
      iconClass: 'ri-book-open-line',
      mobilePrimary: true,
    },
    {
      route: '/glossary',
      label: 'Sözlük & Depolama',
      tip: 'Seri Sözlüğü & 3-Yönlü Depo (Masaüstü)',
      iconClass: 'ri-book-mark-line',
      mobilePrimary: false,
    },
    {
      route: '/queue',
      label: 'Kuyruk & İşler',
      tip: 'Toplu İş & İndirme Kuyruğu (Masaüstü)',
      iconClass: 'ri-list-check-3',
      mobilePrimary: false,
    },
    {
      route: '/settings',
      label: 'AI & Proxy Ayarları',
      tip: '6 Aşamalı AI Model & Proxy (Masaüstü)',
      iconClass: 'ri-equalizer-line',
      mobilePrimary: false,
    },
    {
      route: '/diagnostics',
      label: 'DB Log & Trace',
      tip: 'Veritabanı Trace & Hata Konsolu (Masaüstü)',
      iconClass: 'ri-terminal-box-line',
      mobilePrimary: false,
    },
  ];

  ngOnInit(): void {
    void this.pingBackend();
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
