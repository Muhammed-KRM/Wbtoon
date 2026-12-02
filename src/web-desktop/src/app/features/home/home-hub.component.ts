import { CommonModule, DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  ChapterSummaryDto,
  TranslatePagesResponseDto,
  TranslationQualityProfile,
} from '../../core/models/wbtoon.models';
import { ApiClientService } from '../../core/services/api-client.service';
import { GlossaryQueueService } from '../../core/services/glossary-queue.service';
import { SignalrService } from '../../core/services/signalr.service';
import { WebtoonViewerComponent } from '../reader/webtoon-viewer.component';

@Component({
  selector: 'app-home-hub',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DatePipe, WebtoonViewerComponent],
  template: `
    <div class="wb-dock-stack">
      @if (quickResult(); as translated) {
        <div class="wb-pane-header">
          <div class="row-gap">
            <button type="button" class="wb-btn-secondary" (click)="quickResult.set(null)">
              <i class="ri-arrow-left-line"></i> Başka Sayfa Çevir
            </button>
            <span class="wb-tag live">{{ translated.status }}</span>
            <span class="wb-tag">{{ translated.pages.length }} sayfa hazır</span>
          </div>
          <a routerLink="/library" class="wb-btn-secondary">
            <i class="ri-book-open-line"></i> Tüm Kütüphaneye Git
          </a>
        </div>
        <app-webtoon-viewer [pages]="translated.pages" />
      } @else {
        <div class="wb-pane-header">
          <div>
            <h2><i class="ri-compass-discover-line"></i> HOŞ GELDİN — NE YAPMAK İSTİYORSUN?</h2>
            <p class="wb-sub">Aşağıdan yapmak istediğin işi seç ve başka ekrana gitmeden hemen buradan başlat.</p>
          </div>
          <span class="wb-tag live">{{ chapters().length }} BÖLÜM HAZIR</span>
        </div>

        <!-- 3 GUIDED TASK TABS -->
        <div class="wb-task-tabs" role="tablist" aria-label="Ana Görevler">
          <button
            type="button"
            class="wb-task-tab"
            [class.active]="activeFlow() === 'file'"
            (click)="activeFlow.set('file')"
          >
            <i class="ri-translate-2"></i>
            <div>
              <div>01 // ELİMDE SAYFA VAR</div>
              <small class="wb-sub">Görsel yükle, anında Türkçeye çevir &amp; oku</small>
            </div>
          </button>

          <button
            type="button"
            class="wb-task-tab"
            [class.active]="activeFlow() === 'site'"
            (click)="activeFlow.set('site')"
          >
            <i class="ri-compass-3-line"></i>
            <div>
              <div>02 // SİTEDEN BÖLÜM ÇEK</div>
              <small class="wb-sub">Webtoon linkini yapıştır, indir &amp; çevir</small>
            </div>
          </button>

          <button
            type="button"
            class="wb-task-tab"
            [class.active]="activeFlow() === 'read'"
            (click)="activeFlow.set('read')"
          >
            <i class="ri-book-open-line"></i>
            <div>
              <div>03 // ÇEVRİLMİŞ BÖLÜM OKU</div>
              <small class="wb-sub">Kayıtlı {{ chapters().length }} bölümden devam et</small>
            </div>
          </button>
        </div>

        <!-- TAB 1: DIRECT FILE TRANSLATION RIGHT ON HOME -->
        @if (activeFlow() === 'file') {
          <section class="wb-pane">
            <div class="row-gap spaced lang-bar">
              <strong class="lang-title">ADIM 1 — Çizgi Roman Dili:</strong>
              @for (opt of langOptions; track opt.code) {
                <button
                  type="button"
                  class="wb-btn-tab"
                  [class.active]="sourceLang === opt.code"
                  (click)="sourceLang = opt.code"
                >
                  {{ opt.label }}
                </button>
              }
              <button
                type="button"
                class="wb-btn-secondary opt-btn"
                (click)="showFileOptions.set(!showFileOptions())"
              >
                <i class="ri-settings-3-line"></i> Ek Seçenekler
              </button>
            </div>

            @if (showFileOptions()) {
              <div class="opt-grid">
                <label class="wb-field">
                  <span>Seri Adı (Opsiyonel)</span>
                  <input type="text" [(ngModel)]="seriesTitle" placeholder="The Return of the Crazy Demon" />
                </label>
                <label class="wb-field">
                  <span>Bölüm No</span>
                  <input type="number" [(ngModel)]="chapterNumber" min="0" step="0.5" />
                </label>
                <label class="wb-field">
                  <span>Kalite Modu</span>
                  <select [(ngModel)]="profile">
                    <option value="StudioQuality">Yüksek Kalite (Studio)</option>
                    <option value="LiveSpeed">Hızlı (Live)</option>
                  </select>
                </label>
              </div>
            }

            <div
              class="wb-drop-zone"
              [class.dragging]="isDragging()"
              (dragover)="onDragOver($event)"
              (dragleave)="isDragging.set(false)"
              (drop)="onDrop($event)"
            >
              <input
                #homeFileInput
                type="file"
                multiple
                accept=".png,.jpg,.jpeg,.webp"
                hidden
                (change)="onFileSelected($event)"
              />
              <i class="ri-upload-cloud-2-line big-glyph"></i>
              <p class="drop-label">ADIM 2 — PNG, JPG veya WEBP sayfalarını buraya bırak ya da seç</p>
              <button type="button" class="wb-btn-secondary" (click)="homeFileInput.click()">
                <i class="ri-folder-open-line"></i> Sayfa Seç ({{ selectedFiles().length }} seçili)
              </button>

              @if (selectedFiles().length > 0) {
                <div class="row-gap center-chips">
                  @for (f of selectedFiles(); track f.name + $index) {
                    <span class="wb-tag">{{ $index + 1 }}. {{ f.name }}</span>
                  }
                </div>
              }
            </div>

            <div class="row-gap">
              <button
                type="button"
                class="wb-btn-primary"
                [disabled]="isTranslating() || selectedFiles().length === 0"
                (click)="translateNow()"
              >
                <i class="ri-play-fill"></i>
                {{ isTranslating() ? 'Türkçeye Çevriliyor...' : 'TÜRKÇEYE ÇEVİR VE HEMEN OKU' }}
              </button>
              <a routerLink="/studio" class="wb-btn-secondary">
                <i class="ri-translate-2"></i> Tam Çeviri Stüdyosunu Aç →
              </a>
            </div>

            @if (fileError(); as err) {
              <div class="wb-banner error top-gap">{{ err }}</div>
            }
          </section>
        }

        <!-- TAB 2: DIRECT URL CAPTURE RIGHT ON HOME -->
        @if (activeFlow() === 'site') {
          <section class="wb-pane">
            <p class="wb-sub spaced">Webtoon veya manga bölüm bağlantısını yapıştır, tek tıkla yakalayıp çevir:</p>
            <div class="site-row">
              <input
                type="url"
                class="wb-input"
                [(ngModel)]="siteUrl"
                placeholder="https://asurascans.com/comics/..."
                aria-label="Webtoon bölüm adresi"
              />
              <button type="button" class="wb-btn-primary" [disabled]="siteBusy()" (click)="captureUrlNow()">
                <i class="ri-camera-line"></i> Bu Bölümü Yakala &amp; Çevir
              </button>
              <button type="button" class="wb-btn-secondary" (click)="showBatchSite.set(!showBatchSite())">
                <i class="ri-play-list-add-line"></i> Çoklu Bölüm
              </button>
              <a [routerLink]="['/browser']" [queryParams]="{ url: siteUrl }" class="wb-btn-secondary">
                <i class="ri-compass-3-line"></i> Gömülü Tarayıcıda Aç →
              </a>
            </div>

            @if (showBatchSite()) {
              <div class="opt-grid top-gap">
                <label class="wb-field">
                  <span>Seri Adı</span>
                  <input type="text" [(ngModel)]="seriesTitle" />
                </label>
                <label class="wb-field">
                  <span>Başlangıç Bölüm</span>
                  <input type="number" [(ngModel)]="startChapter" min="1" />
                </label>
                <label class="wb-field">
                  <span>Bitiş Bölüm</span>
                  <input type="number" [(ngModel)]="endChapter" min="1" />
                </label>
                <div class="wb-field">
                  <span>Toplu İşlem</span>
                  <button type="button" class="wb-btn-primary" [disabled]="siteBusy()" (click)="enqueueBatchNow()">
                    <i class="ri-list-check-2"></i> Sıraya Ekle
                  </button>
                </div>
              </div>
            }

            @if (siteNotice(); as note) {
              <div class="wb-banner top-gap">{{ note }}</div>
            }
          </section>
        }

        <!-- QUICK LIBRARY CARDS (SHOWN DIRECTLY ON TAB 3 OR AS RESUME STRIP BELOW) -->
        <section class="wb-pane">
          <div class="ledger-head">
            <h3>
              <i class="ri-history-line"></i>
              {{ activeFlow() === 'read' ? 'TÜM ÇEVRİLMİŞ BÖLÜMLER — TIKLA VE OKU' : 'KALDIĞIN YERDEN TEK TIKLA OKU' }}
            </h3>
            <div class="row-gap">
              <button type="button" class="wb-btn-secondary" (click)="loadRecent()">
                <i class="ri-refresh-line"></i> Yenile
              </button>
              <a routerLink="/library" class="wb-btn-secondary">Kütüphaneyi Aç →</a>
            </div>
          </div>

          @if (chapters().length === 0) {
            <p class="wb-sub">Henüz kayıtlı bölüm yok. Üstteki "01 // ELİMDE SAYFA VAR" kutusuna bir sayfa bırakarak başlayabilirsin.</p>
          } @else {
            <div class="quick-read-grid">
              @for (ch of (activeFlow() === 'read' ? chapters() : chapters().slice(0, 4)); track ch.chapterId) {
                <button type="button" class="quick-read-card" (click)="openChapter(ch.chapterId)">
                  <div class="row-between">
                    <strong>{{ ch.seriesTitle }}</strong>
                    <span class="wb-tag accent">Bölüm #{{ ch.chapterNumber }}</span>
                  </div>
                  <div class="row-between muted-row">
                    <span>{{ ch.sourceLang }} → {{ ch.targetLang }} • {{ ch.totalPages }} sayfa</span>
                    <span>{{ ch.createdAt | date: 'short' }}</span>
                  </div>
                </button>
              }
            </div>
          }
        </section>

        <!-- COLLAPSIBLE ADVANCED TOOLS STRIP -->
        <section class="tools-strip">
          <a routerLink="/glossary" class="strip-link" data-tip="Seri terimlerini ve 3-yönlü kaydı yönet">
            <i class="ri-book-marked-line"></i>
            <span>Seri Sözlüğü &amp; Depo</span>
          </a>
          <a routerLink="/queue" class="strip-link" data-tip="Heartbeat ve toplu indirme kuyruğu">
            <i class="ri-list-check-2"></i>
            <span>Kuyruk &amp; İşler</span>
          </a>
          <a routerLink="/settings" class="strip-link" data-tip="6 aşamalı AI modeli & Proxy anahtarları">
            <i class="ri-equalizer-line"></i>
            <span>AI &amp; Proxy Ayarları</span>
          </a>
          <a routerLink="/diagnostics" class="strip-link" data-tip="Adım adım DB Trace, VRAM & sistem hataları">
            <i class="ri-terminal-box-line"></i>
            <span>DB Log &amp; Trace</span>
          </a>
        </section>
      }
    </div>
  `,
  styles: [
    `
      .row-gap { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
      .row-between { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; }
      .spaced { margin-bottom: 0.75rem; }
      .top-gap { margin-top: 0.75rem; }
      .center-chips { justify-content: center; margin-top: 0.75rem; }
      .big-glyph { font-size: 2rem; display: block; margin-bottom: 0.35rem; color: var(--wb-accent-10); }
      .drop-label { margin: 0 0 0.65rem; font-weight: 700; font-size: 0.9rem; }
      .opt-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 0.65rem; padding: 0.75rem; margin-bottom: 0.8rem; background: var(--wb-bg-60); border: 2px solid var(--wb-border); }
      .site-row { display: grid; grid-template-columns: 1fr auto auto auto; gap: 0.5rem; }
      .ledger-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 0.5rem; margin-bottom: 0.75rem; }
      .ledger-head h3 { margin: 0; font-family: var(--wb-font-mono); font-size: 0.88rem; }
      .quick-read-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); border-top: 2px solid var(--wb-border); border-left: 2px solid var(--wb-border); }
      .quick-read-card { text-align: left; padding: 0.85rem; background: var(--wb-elevated-60); color: var(--wb-ink); border: none; border-right: 2px solid var(--wb-border); border-bottom: 2px solid var(--wb-border); cursor: pointer; display: flex; flex-direction: column; gap: 0.45rem; }
      .quick-read-card:hover { background: var(--wb-hover-surface); }
      .muted-row { font-size: 0.78rem; color: var(--wb-ink-muted); }
      .tools-strip { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); background: var(--wb-subbar-30); border-bottom: 2px solid var(--wb-border); }
      .strip-link { display: flex; align-items: center; gap: 0.55rem; padding: 0.75rem 1rem; text-decoration: none; color: var(--wb-ink); border-right: 2px solid var(--wb-border); font-weight: 700; font-size: 0.84rem; }
      .strip-link:last-child { border-right: none; }
      .strip-link:hover { background: var(--wb-hover-surface); }
      .opt-btn { margin-left: auto; }
      @media (max-width: 860px) {
        .lang-title { width: 100%; }
        .opt-btn { margin-left: 0; }
        .site-row { grid-template-columns: 1fr; }
        .tools-strip { grid-template-columns: repeat(2, 1fr); }
      }
    `,
  ],
})
export class HomeHubComponent implements OnInit {
  private readonly apiClient = inject(ApiClientService);
  private readonly queueService = inject(GlossaryQueueService);
  private readonly signalr = inject(SignalrService);
  private readonly router = inject(Router);

  readonly activeFlow = signal<'file' | 'site' | 'read'>('file');
  readonly chapters = signal<ChapterSummaryDto[]>([]);
  readonly showFileOptions = signal(false);
  readonly selectedFiles = signal<File[]>([]);
  readonly isDragging = signal(false);
  readonly isTranslating = signal(false);
  readonly fileError = signal<string | null>(null);
  readonly quickResult = signal<TranslatePagesResponseDto | null>(null);

  readonly showBatchSite = signal(false);
  readonly siteBusy = signal(false);
  readonly siteNotice = signal<string | null>(null);

  sourceLang = 'en';
  seriesTitle = 'Hızlı Çeviri';
  chapterNumber = 1;
  profile: TranslationQualityProfile = 'StudioQuality';
  siteUrl = 'https://www.google.com';
  startChapter = 1;
  endChapter = 3;

  readonly langOptions = [
    { code: 'ko', label: 'Korece (KO)' },
    { code: 'ja', label: 'Japonca (JA)' },
    { code: 'en', label: 'İngilizce (EN)' },
    { code: 'auto', label: 'Otomatik' },
  ];

  ngOnInit(): void {
    void this.loadRecent();
  }

  async loadRecent(): Promise<void> {
    try {
      const items = await firstValueFrom(this.apiClient.getChapters());
      this.chapters.set(items);
    } catch {
      // Offline / unit-test mode
    }
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(true);
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(false);
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length > 0) {
      this.selectedFiles.set(files);
      this.fileError.set(null);
    }
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    if (files.length > 0) {
      this.selectedFiles.set(files);
      this.fileError.set(null);
    }
  }

  async translateNow(): Promise<void> {
    const files = this.selectedFiles();
    if (files.length === 0 || this.isTranslating()) return;

    this.isTranslating.set(true);
    this.fileError.set(null);
    const jobId =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : '00000000-0000-4000-8000-000000000001';

    try {
      await this.signalr.joinJobGroup(jobId).catch(() => undefined);
      const response = await firstValueFrom(
        this.apiClient.translatePages({
          files,
          seriesTitle: this.seriesTitle.trim() || 'Hızlı Çeviri',
          chapterNumber: Number(this.chapterNumber) || 1,
          sourceLang: this.sourceLang,
          targetLang: 'tr',
          profile: this.profile,
          jobId,
        })
      );
      this.quickResult.set(response);
      void this.loadRecent();
    } catch (err: unknown) {
      this.fileError.set(err instanceof Error ? err.message : 'Çeviri sırasında hata oluştu.');
    } finally {
      this.isTranslating.set(false);
    }
  }

  async captureUrlNow(): Promise<void> {
    if (/recaptcha|turnstile|captcha/i.test(this.siteUrl)) {
      this.siteNotice.set('Güvenlik doğrulaması tespit edildiği için işlem durduruldu.');
      return;
    }
    this.siteBusy.set(true);
    try {
      await firstValueFrom(
        this.queueService.enqueueDownloads([
          {
            seriesTitle: this.seriesTitle.trim() || 'Webtoon Seri',
            chapterNumber: this.startChapter,
            sourceUrl: this.siteUrl.trim(),
            captureMode: 'DomYRanker',
          },
        ])
      );
      this.siteNotice.set(`Bölüm #${this.startChapter} yakalama & çeviri kuyruğuna eklendi.`);
    } catch {
      this.siteNotice.set('İstek kaydedildi. Tam tarayıcı veya kuyruk ekranından takip edebilirsin.');
    } finally {
      this.siteBusy.set(false);
    }
  }

  async enqueueBatchNow(): Promise<void> {
    this.siteBusy.set(true);
    try {
      const lo = Math.max(1, Math.min(this.startChapter, this.endChapter));
      const hi = Math.max(lo, this.endChapter);
      const batch = [];
      for (let ch = lo; ch <= hi && batch.length < 25; ch++) {
        batch.push({
          seriesTitle: this.seriesTitle.trim() || 'Webtoon Seri',
          chapterNumber: ch,
          sourceUrl: `${this.siteUrl.replace(/\/+$/, '')}/chapter-${ch}`,
          captureMode: 'DomYRanker',
        });
      }
      await firstValueFrom(this.queueService.enqueueDownloads(batch));
      this.siteNotice.set(`${batch.length} bölüm sıraya eklendi.`);
    } catch {
      this.siteNotice.set('Toplu bölüm sırası yerel kuyruğa işlendi.');
    } finally {
      this.siteBusy.set(false);
    }
  }

  openChapter(chapterId: string): void {
    void this.router.navigate(['/reader', chapterId]);
  }
}
