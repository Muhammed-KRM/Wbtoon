import { CommonModule } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  TranslatePagesResponseDto,
  TranslationQualityProfile,
} from '../../core/models/wbtoon.models';
import { ApiClientService } from '../../core/services/api-client.service';
import { SignalrService } from '../../core/services/signalr.service';
import { WebtoonViewerComponent } from './webtoon-viewer.component';

@Component({
  selector: 'app-translate-studio',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, WebtoonViewerComponent],
  template: `
    <div class="wb-dock-stack">
      <!-- PROGRESSIVE WORKFLOW STEP STRIP -->
      <div class="wb-step-strip">
        <div class="wb-step-item" [class.active]="!isTranslating() && !result()" [class.done]="result() !== null">
          <i class="ri-upload-2-line"></i>
          <span>01 // SAYFA YÜKLE</span>
        </div>
        <div class="wb-step-item" [class.active]="isTranslating()" [class.done]="result() !== null">
          <i class="ri-cpu-line"></i>
          <span>02 // AI ÇEVİRİ &amp; DİZGİ</span>
        </div>
        <div class="wb-step-item" [class.active]="result() !== null">
          <i class="ri-book-open-line"></i>
          <span>03 // TÜRKÇE OKUYUCU</span>
        </div>
      </div>

      @if (!result()) {
        <div class="wb-pane-header">
          <div>
            <h2><i class="ri-translate-2"></i> WEBTOON SAYFA ÇEVİRİ STÜDYOSU</h2>
            <p class="wb-sub">1) Görselleri seç ve kaynak dili işaretle → 2) Türkçeye Çevir butonuna bas.</p>
          </div>
          <span class="wb-tag" [class.live]="signalr.connectionState() === 'connected'">
            <i class="ri-broadcast-line"></i> SignalR: {{ signalr.connectionState() }}
          </span>
        </div>

        <section class="wb-pane">
          <!-- QUICK SOURCE LANGUAGE CHIPS + DROP ZONE -->
          <div class="lang-quick-row">
            <span class="wb-sub"><strong>KAYNAK DİL:</strong></span>
            @for (opt of langOptions; track opt.code) {
              <button
                type="button"
                class="wb-btn-tab"
                [class.active]="sourceLang === opt.code"
                (click)="sourceLang = opt.code"
                [attr.data-tip]="opt.tip"
              >
                {{ opt.label }}
              </button>
            }

            <button
              type="button"
              class="wb-btn-secondary"
              style="margin-left: auto"
              (click)="showAdvanced.set(!showAdvanced())"
              data-tip="Seri Adı, Bölüm No ve Kalite Profilini Göster/Gizle"
            >
              <i [class]="showAdvanced() ? 'ri-arrow-up-s-line' : 'ri-settings-4-line'"></i>
              Bölüm Bilgisi &amp; Kalite ({{ profile }})
            </button>
          </div>

          @if (showAdvanced()) {
            <div class="adv-grid">
              <label class="wb-field">
                <span>Seri Adı</span>
                <input type="text" [(ngModel)]="seriesTitle" placeholder="The Return of the Crazy Demon" />
              </label>
              <label class="wb-field">
                <span>Bölüm No</span>
                <input type="number" [(ngModel)]="chapterNumber" min="0" step="0.5" />
              </label>
              <label class="wb-field">
                <span>Hedef Dil</span>
                <select [(ngModel)]="targetLang">
                  <option value="tr">Türkçe (tr)</option>
                  <option value="en">İngilizce (en)</option>
                </select>
              </label>
              <label class="wb-field">
                <span>Çeviri Profili</span>
                <select [(ngModel)]="profile">
                  <option value="StudioQuality">StudioQuality (Yüksek Kalite)</option>
                  <option value="LiveSpeed">LiveSpeed (Hız Öncelikli)</option>
                </select>
              </label>
            </div>
          }

          <div
            class="drop-box"
            [class.dragging]="isDragging()"
            (dragover)="onDragOver($event)"
            (dragleave)="isDragging.set(false)"
            (drop)="onDrop($event)"
          >
            <input
              #fileInput
              type="file"
              multiple
              accept=".png,.jpg,.jpeg,.webp"
              hidden
              (change)="onFileSelected($event)"
            />
            <i class="ri-image-add-line drop-icon"></i>
            <p class="drop-title">PNG, JPG veya WEBP webtoon sayfalarını buraya bırak veya seç</p>
            <button type="button" class="wb-btn-secondary" (click)="fileInput.click()">
              <i class="ri-folder-open-line"></i> Dosya Seç ({{ selectedFiles().length }} seçili)
            </button>

            @if (selectedFiles().length > 0) {
              <div class="file-chips">
                @for (file of selectedFiles(); track file.name + $index) {
                  <span class="wb-tag">{{ $index + 1 }}. {{ file.name }} ({{ formatKb(file.size) }})</span>
                }
              </div>
            }
          </div>

          <div class="cta-row">
            <button
              type="button"
              class="wb-btn-primary"
              [disabled]="isTranslating() || selectedFiles().length === 0"
              (click)="startTranslation()"
            >
              <i class="ri-play-fill"></i>
              {{ isTranslating() ? 'Çevriliyor...' : 'Türkçeye Çevir ve Render Et' }}
            </button>

            @if (errorMessage(); as err) {
              <div class="wb-banner error">{{ err }}</div>
            }
          </div>

          @if (isTranslating() || signalr.latestProgress()) {
            <div class="progress-panel">
              <div class="progress-meta">
                <strong>{{ signalr.latestProgress()?.stage ?? 'Hazırlanıyor' }}</strong>
                <span>%{{ signalr.latestProgress()?.percent ?? 5 }}</span>
              </div>
              <div class="progress-track">
                <div class="progress-fill" [style.width.%]="signalr.latestProgress()?.percent ?? 5"></div>
              </div>
              <small>{{ signalr.latestProgress()?.message ?? 'Pipeline aşamaları başlatılıyor...' }}</small>
            </div>
          }
        </section>
      } @else {
        <!-- RESULT STATE: COLLAPSES UPLOAD FORM & DEDICATES VIEW TO READER -->
        <div class="wb-pane-header">
          <div class="result-bar-left">
            <button
              type="button"
              class="wb-btn-secondary"
              (click)="backToUpload()"
              data-tip="Form Bilgilerini Koruyarak Yükleme Ekranına Dön"
            >
              <i class="ri-arrow-left-line"></i> Yeni Dosya Çevir
            </button>
            <span class="wb-tag live">{{ result()!.status }}</span>
            <span class="wb-tag">{{ result()!.cacheHit ? 'SHA-256 Önbellek' : 'Taze AI Çeviri' }}</span>
            <span class="wb-tag">{{ result()!.modelUsed ?? 'AI' }} • {{ result()!.pages.length }} sayfa</span>
          </div>
          <a
            [routerLink]="['/diagnostics']"
            [queryParams]="{ traceId: result()!.traceId }"
            class="wb-btn-secondary"
            data-tip="Bu Çevirinin DB Trace Kaydını İncele"
          >
            <i class="ri-terminal-box-line"></i> DB Trace ({{ result()!.traceId.slice(0, 8) }})
          </a>
        </div>

        <app-webtoon-viewer [pages]="result()!.pages" />
      }
    </div>
  `,
  styles: [
    `
      .lang-quick-row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.45rem; margin-bottom: 0.9rem; }
      .adv-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(175px, 1fr)); gap: 0.75rem; padding: 0.85rem; margin-bottom: 0.9rem; background: var(--wb-bg-60); border: 2px solid var(--wb-border); }
      .drop-box { border: 2px dashed var(--wb-border); background: #ffffff; padding: 1.4rem 1rem; text-align: center; margin-bottom: 1rem; }
      .drop-box.dragging { background: #fef3c7; border-color: var(--wb-accent-10); }
      .drop-icon { font-size: 2rem; display: block; margin-bottom: 0.35rem; }
      .drop-title { margin: 0 0 0.7rem; font-size: 0.9rem; font-weight: 700; }
      .file-chips { display: flex; flex-wrap: wrap; justify-content: center; gap: 0.4rem; margin-top: 0.85rem; }
      .cta-row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.85rem; }
      .progress-panel { margin-top: 1rem; padding: 0.8rem; border: 2px solid var(--wb-border); background: var(--wb-subbar-30); }
      .progress-meta { display: flex; justify-content: space-between; font-family: var(--wb-font-mono); font-size: 0.82rem; margin-bottom: 0.35rem; }
      .progress-track { height: 12px; border: 2px solid var(--wb-border); background: #ffffff; margin-bottom: 0.35rem; }
      .progress-fill { height: 100%; background: var(--wb-accent-10); transition: width 180ms linear; }
      .result-bar-left { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
    `,
  ],
})
export class TranslateStudioComponent {
  private readonly apiClient = inject(ApiClientService);
  readonly signalr = inject(SignalrService);

  seriesTitle = 'The Return of the Crazy Demon';
  chapterNumber = 222;
  sourceLang = 'en';
  targetLang = 'tr';
  profile: TranslationQualityProfile = 'StudioQuality';

  readonly langOptions = [
    { code: 'ko', label: 'Korece (KO)', tip: 'Manhwa / Kore Webtoon' },
    { code: 'ja', label: 'Japonca (JA)', tip: 'Manga / Dikey Metin' },
    { code: 'en', label: 'İngilizce (EN)', tip: 'İngilizce Scanlation' },
    { code: 'auto', label: 'Otomatik', tip: 'Dili OCR ile belirle' },
  ];

  readonly showAdvanced = signal(typeof window === 'undefined' ? true : window.innerWidth >= 768);
  readonly selectedFiles = signal<File[]>([]);
  readonly isDragging = signal(false);
  readonly isTranslating = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly result = signal<TranslatePagesResponseDto | null>(null);

  backToUpload(): void {
    this.result.set(null);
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
      this.errorMessage.set(null);
    }
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    if (files.length > 0) {
      this.selectedFiles.set(files);
      this.errorMessage.set(null);
    }
  }

  formatKb(bytes: number): string {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  async startTranslation(): Promise<void> {
    const files = this.selectedFiles();
    if (files.length === 0 || this.isTranslating()) return;

    this.isTranslating.set(true);
    this.errorMessage.set(null);
    this.signalr.clearProgress();

    const jobId =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : '00000000-0000-4000-8000-000000000001';

    try {
      await this.signalr.joinJobGroup(jobId).catch(() => undefined);
      const response = await firstValueFrom(
        this.apiClient.translatePages({
          files,
          seriesTitle: this.seriesTitle,
          chapterNumber: Number(this.chapterNumber) || 1,
          sourceLang: this.sourceLang,
          targetLang: this.targetLang,
          profile: this.profile,
          jobId,
        })
      );
      this.result.set(response);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Çeviri sırasında beklenmeyen bir hata oluştu.';
      this.errorMessage.set(msg);
    } finally {
      this.isTranslating.set(false);
    }
  }
}
