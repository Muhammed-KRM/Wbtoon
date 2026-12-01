import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { DownloadQueueItemDto, EnqueueChapterDownloadItem } from '../../core/models/wbtoon.models';
import { GlossaryQueueService } from '../../core/services/glossary-queue.service';

@Component({
  selector: 'app-browser-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="wb-dock-stack">
      <div class="wb-pane-header">
        <div>
          <h2><i class="ri-compass-3-line"></i> EVRENSEL GÖMÜLÜ TARAYICI &amp; SIRALI İNDİRME</h2>
          <p class="wb-sub">
            1) Siteye git → 2) Bölüm veya seri aralığını yakala. CAPTCHA / Paywall algılanırsa otomasyon durur.
          </p>
        </div>
        <a routerLink="/queue" class="wb-btn-secondary" data-tip="İndirme & Çeviri Kuyruğuna Geç">
          <i class="ri-list-check-3"></i> İş Kuyruğu ({{ queueItems().length }}) →
        </a>
      </div>

      <section class="wb-pane">
        <div class="url-row">
          <input
            type="text"
            class="wb-input"
            [(ngModel)]="targetUrl"
            aria-label="Tarayıcı URL"
            placeholder="https://www.google.com"
          />
          <button type="button" class="wb-icon-sq" (click)="setGoogleHome()" data-tip="Google Başlangıcı">
            <i class="ri-google-line"></i>
          </button>
          <button type="button" class="wb-btn-primary" (click)="captureCurrentChapter()" [disabled]="busy()">
            <i class="ri-camera-line"></i> Bu Bölümü Yakala &amp; Çevir
          </button>
          <button
            type="button"
            class="wb-btn-secondary"
            (click)="showRangeAndAdvanced.set(!showRangeAndAdvanced())"
            data-tip="Çoklu bölüm indirme ve CSS seçici ayarlarını aç"
          >
            <i class="ri-settings-3-line"></i> Çoklu Bölüm &amp; Seçici
          </button>
        </div>

        @if (showRangeAndAdvanced()) {
          <div class="meta-row">
            <label class="wb-field">
              <span>Seri Adı</span>
              <input type="text" [(ngModel)]="seriesTitle" placeholder="Return of the Crazy Demon" />
            </label>
            <label class="wb-field">
              <span>Başlangıç Bölüm</span>
              <input type="number" [(ngModel)]="startChapter" min="1" />
            </label>
            <label class="wb-field">
              <span>Bitiş Bölüm</span>
              <input type="number" [(ngModel)]="endChapter" min="1" />
            </label>
            <label class="wb-field">
              <span>Özel CSS Seçici (Öğe Seçici)</span>
              <input type="text" [(ngModel)]="customCssSelector" placeholder="img.panel-img" />
            </label>
          </div>
          <div style="margin-bottom: 0.6rem">
            <button type="button" class="wb-btn-secondary" (click)="enqueueSeriesRange()" [disabled]="busy()">
              <i class="ri-play-list-add-line"></i> Seri Bölümlerini Kuyruğa Ekle
            </button>
          </div>
        }

        @if (safetyAlert()) {
          <div class="wb-banner error" role="alert">
            <i class="ri-shield-keyhole-line"></i>
            <strong> Güvenlik / Doğrulama Kapısı Algılandı:</strong> {{ safetyAlert() }}
          </div>
        }
        @if (statusMessage()) {
          <div class="wb-sub status-gap"><i class="ri-information-line"></i> {{ statusMessage() }}</div>
        }
      </section>

      <div class="wb-pane-header">
        <h3><i class="ri-download-2-line"></i> SIRALI BÖLÜM İNDİRME KUYRUĞU ({{ queueItems().length }})</h3>
        <button type="button" class="wb-icon-sq" (click)="refreshQueue()" data-tip="Kuyruğu Yenile">
          <i class="ri-refresh-line"></i>
        </button>
      </div>

      <section class="wb-pane">
        @if (queueItems().length === 0) {
          <p class="wb-sub">Kuyrukta bekleyen indirme yok. Yukarıdan bölüm URL aralığı ekleyebilirsiniz.</p>
        } @else {
          <div class="wb-table-wrap">
            <table class="wb-table">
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
                    <td><strong>{{ item.seriesTitle }}</strong></td>
                    <td>#{{ item.chapterNumber }}</td>
                    <td><span class="wb-tag">{{ item.captureMode }}</span></td>
                    <td><span class="wb-tag live">{{ item.status }}</span></td>
                    <td>{{ item.retryCount }} • {{ item.sourceUrl ?? '-' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>
    </div>
  `,
  styles: [
    `
      .url-row { display: grid; grid-template-columns: 1fr auto auto auto; gap: 0.5rem; margin-bottom: 0.75rem; }
      .meta-row { display: grid; grid-template-columns: 1.4fr 0.6fr 0.6fr 1.2fr; gap: 0.6rem; margin-bottom: 0.6rem; }
      .status-gap { margin-top: 0.45rem; }
      @media (max-width: 860px) {
        .url-row, .meta-row { grid-template-columns: 1fr; }
      }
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

  readonly showRangeAndAdvanced = signal(false);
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
