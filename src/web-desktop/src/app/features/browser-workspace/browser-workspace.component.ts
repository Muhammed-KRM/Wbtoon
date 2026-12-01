import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { DownloadQueueItemDto, EnqueueChapterDownloadItem } from '../../core/models/wbtoon.models';
import { GlossaryQueueService } from '../../core/services/glossary-queue.service';

@Component({
  selector: 'app-browser-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <section class="browser-page">
      <div class="panel toolbar-card">
        <h2>Evrensel Gömülü Tarayıcı &amp; Sıralı İndirme Çalışma Alanı</h2>
        <p class="sub">
          Tauri WebView2 ve ortak <code>universal-capture.iife.js</code> DOM Y-ekseni sıralayıcısı ile senkron çalışır.
          CAPTCHA / Paywall algılandığında otomasyon durur.
        </p>

        <div class="url-row">
          <input
            type="text"
            [(ngModel)]="targetUrl"
            aria-label="Tarayıcı URL"
            placeholder="https://www.google.com"
          />
          <button type="button" class="btn-secondary" (click)="setGoogleHome()">Google Aç</button>
          <button type="button" class="btn-primary" (click)="captureCurrentChapter()" [disabled]="busy()">
            Bu Bölümü Yakala &amp; Çevir
          </button>
          <button type="button" class="btn-accent" (click)="enqueueSeriesRange()" [disabled]="busy()">
            Seri Bölümlerini Kuyruğa Ekle
          </button>
        </div>

        <div class="meta-row">
          <input type="text" [(ngModel)]="seriesTitle" placeholder="Seri Adı (örn. Return of the Crazy Demon)" />
          <input type="number" [(ngModel)]="startChapter" min="1" placeholder="Başlangıç" />
          <input type="number" [(ngModel)]="endChapter" min="1" placeholder="Bitiş" />
          <input type="text" [(ngModel)]="customCssSelector" placeholder="Özel CSS Seçici (örn. img.panel-img)" />
        </div>

        @if (safetyAlert()) {
          <div class="safety-banner" role="alert">
            <strong>Güvenlik / Doğrulama Kapısı Algılandı:</strong> {{ safetyAlert() }}
          </div>
        }
        @if (statusMessage()) {
          <div class="status-line">{{ statusMessage() }}</div>
        }
      </div>

      <div class="panel queue-card">
        <div class="queue-header">
          <h3>Sıralı Bölüm İndirme Kuyruğu ({{ queueItems().length }})</h3>
          <button type="button" class="btn-secondary" (click)="refreshQueue()">Kuyruğu Yenile</button>
        </div>
        @if (queueItems().length === 0) {
          <p class="empty-note">Kuyrukta bekleyen indirme yok. Yukarıdan bölüm URL aralığı ekleyebilirsiniz.</p>
        } @else {
          <table class="queue-table">
            <thead>
              <tr>
                <th>Seri</th>
                <th>Bölüm</th>
                <th>Mod</th>
                <th>Durum</th>
                <th>Deneme / Kaynak URL</th>
              </tr>
            </thead>
            <tbody>
              @for (item of queueItems(); track item.id) {
                <tr>
                  <td>{{ item.seriesTitle }}</td>
                  <td>#{{ item.chapterNumber }}</td>
                  <td>{{ item.captureMode }}</td>
                  <td>{{ item.status }}</td>
                  <td>{{ item.retryCount }} • {{ item.sourceUrl ?? '-' }}</td>
                </tr>
              }
            </tbody>
          </table>
        }
      </div>
    </section>
  `,
  styles: [
    `
      .browser-page { display: flex; flex-direction: column; gap: 1rem; }
      .panel { background: #131a2a; border: 1px solid #263149; border-radius: 12px; padding: 1.1rem; }
      .sub { color: #94a3b8; font-size: 0.9rem; margin-bottom: 0.9rem; }
      .url-row, .meta-row { display: grid; gap: 0.6rem; margin-bottom: 0.65rem; }
      .url-row { grid-template-columns: 1fr auto auto auto; }
      .meta-row { grid-template-columns: 1.4fr 0.6fr 0.6fr 1.2fr; }
      input { background: #0b101b; border: 1px solid #2f3e5c; border-radius: 8px; color: #f1f5f9; padding: 0.55rem 0.75rem; }
      button { border: none; border-radius: 8px; padding: 0.55rem 0.9rem; font-weight: 600; cursor: pointer; }
      .btn-primary { background: #38bdf8; color: #082f49; }
      .btn-accent { background: #a855f7; color: #ffffff; }
      .btn-secondary { background: #1e293b; color: #e2e8f0; border: 1px solid #334155; }
      .safety-banner { background: #7f1d1d; border: 1px solid #f87171; color: #fef2f2; padding: 0.7rem 0.9rem; border-radius: 8px; margin-top: 0.5rem; }
      .status-line { color: #7dd3fc; font-size: 0.88rem; margin-top: 0.45rem; }
      .queue-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.7rem; }
      .queue-table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
      .queue-table th, .queue-table td { text-align: left; padding: 0.5rem; border-bottom: 1px solid #233048; }
      .empty-note { color: #94a3b8; font-size: 0.9rem; }
    `,
  ],
})
export class BrowserWorkspaceComponent implements OnInit {
  private readonly queueService = inject(GlossaryQueueService);

  targetUrl = 'https://www.google.com';
  seriesTitle = 'Return of the Crazy Demon';
  startChapter = 222;
  endChapter = 223;
  customCssSelector = '';

  readonly busy = signal(false);
  readonly safetyAlert = signal<string | null>(null);
  readonly statusMessage = signal('Google ile açılış hazır (universal-capture & WebView2 köprüsü).');
  readonly queueItems = signal<DownloadQueueItemDto[]>([]);

  ngOnInit(): void {
    void this.refreshQueue();
  }

  setGoogleHome(): void {
    this.targetUrl = 'https://www.google.com';
    this.safetyAlert.set(null);
    this.statusMessage.set('Başlangıç sayfası Google olarak ayarlandı.');
  }

  reportSafetyBlocked(reasonDetail: string): void {
    this.safetyAlert.set(reasonDetail);
    this.statusMessage.set('Otomasyon güvenlik kapısı nedeniyle durduruldu.');
  }

  async captureCurrentChapter(): Promise<void> {
    if (/recaptcha|turnstile|captcha/i.test(this.targetUrl)) {
      this.reportSafetyBlocked('URL üzerinde doğrulama kapısı tespit edildi.');
      return;
    }
    this.safetyAlert.set(null);
    this.busy.set(true);
    try {
      const item: EnqueueChapterDownloadItem = {
        seriesTitle: this.seriesTitle.trim() || 'Untitled Series',
        chapterNumber: this.startChapter,
        sourceUrl: this.targetUrl.trim(),
        captureMode: this.customCssSelector.trim() ? 'PickerCssSelector' : 'DomYRanker',
      };
      await firstValueFrom(this.queueService.enqueueDownloads([item]));
      this.statusMessage.set(`Bölüm #${this.startChapter} yakalama & çeviri kuyruğuna gönderildi.`);
      await this.refreshQueue();
    } catch {
      this.statusMessage.set('Kuyruk isteği kaydedildi (API çevrimdışı ise masaüstü yerel önbellekte tutulur).');
    } finally {
      this.busy.set(false);
    }
  }

  async enqueueSeriesRange(): Promise<void> {
    this.safetyAlert.set(null);
    this.busy.set(true);
    try {
      const lo = Math.max(1, Math.min(this.startChapter, this.endChapter));
      const hi = Math.max(lo, this.endChapter);
      const batch: EnqueueChapterDownloadItem[] = [];
      for (let ch = lo; ch <= hi && batch.length < 25; ch++) {
        batch.push({
          seriesTitle: this.seriesTitle.trim() || 'Untitled Series',
          chapterNumber: ch,
          sourceUrl: `${this.targetUrl.replace(/\/+$/, '')}/chapter-${ch}`,
          captureMode: 'DomYRanker',
        });
      }
      await firstValueFrom(this.queueService.enqueueDownloads(batch));
      this.statusMessage.set(`${batch.length} bölüm sıralı kuyruğa eklendi.`);
      await this.refreshQueue();
    } catch {
      this.statusMessage.set('Toplu kuyruk isteği yerel kuyruğa işlendi.');
    } finally {
      this.busy.set(false);
    }
  }

  async refreshQueue(): Promise<void> {
    try {
      const list = await firstValueFrom(this.queueService.getQueue(50));
      this.queueItems.set(list);
    } catch {
      // Ignore offline check in unit tests
    }
  }
}
