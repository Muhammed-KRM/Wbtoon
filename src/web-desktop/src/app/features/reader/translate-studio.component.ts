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
    <div class="studio-page">
      <section class="panel upload-card">
        <div class="card-header">
          <div>
            <h2>Webtoon Sayfa Çeviri Stüdyosu</h2>
            <p class="subtitle">
              Tekli veya çoklu uzun şerit görselleri yükleyin; Stitch + OCR + AI Çeviri + LaMa Inpaint + Türkçe Dizgi anında çalışsın.
            </p>
          </div>
          <span class="signalr-pill" [class.ok]="signalr.connectionState() === 'connected'">
            SignalR: {{ signalr.connectionState() }}
          </span>
        </div>

        <div class="form-grid">
          <label>
            <span>Seri Adı</span>
            <input type="text" [(ngModel)]="seriesTitle" placeholder="The Return of the Crazy Demon" />
          </label>
          <label>
            <span>Bölüm No</span>
            <input type="number" [(ngModel)]="chapterNumber" min="0" step="0.5" />
          </label>
          <label>
            <span>Kaynak Dil</span>
            <select [(ngModel)]="sourceLang">
              <option value="en">İngilizce (en)</option>
              <option value="ko">Korece (ko)</option>
              <option value="ja">Japonca (ja)</option>
              <option value="auto">Otomatik (auto)</option>
            </select>
          </label>
          <label>
            <span>Hedef Dil</span>
            <select [(ngModel)]="targetLang">
              <option value="tr">Türkçe (tr)</option>
              <option value="en">İngilizce (en)</option>
            </select>
          </label>
          <label>
            <span>Çeviri Profili</span>
            <select [(ngModel)]="profile">
              <option value="StudioQuality">StudioQuality (Yüksek Kalite)</option>
              <option value="LiveSpeed">LiveSpeed (Hız Öncelikli)</option>
            </select>
          </label>
        </div>

        <div
          class="drop-zone"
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
          <p class="drop-title">PNG, JPG veya WEBP webtoon sayfalarını buraya sürükleyip bırakın</p>
          <button type="button" class="btn-secondary" (click)="fileInput.click()">
            Dosya Seç ({{ selectedFiles().length }} seçili)
          </button>

          @if (selectedFiles().length > 0) {
            <ul class="file-list">
              @for (file of selectedFiles(); track file.name + $index) {
                <li>{{ $index + 1 }}. {{ file.name }} ({{ formatKb(file.size) }})</li>
              }
            </ul>
          }
        </div>

        <div class="actions-row">
          <button
            type="button"
            class="btn-primary"
            [disabled]="isTranslating() || selectedFiles().length === 0"
            (click)="startTranslation()"
          >
            {{ isTranslating() ? 'Çevriliyor...' : 'Türkçeye Çevir ve Render Et' }}
          </button>

          @if (errorMessage(); as err) {
            <span class="error-banner">{{ err }}</span>
          }
        </div>

        @if (isTranslating() || signalr.latestProgress()) {
          <div class="progress-box">
            <div class="progress-meta">
              <strong>{{ signalr.latestProgress()?.stage ?? 'Hazırlanıyor' }}</strong>
              <span>%{{ signalr.latestProgress()?.percent ?? 5 }}</span>
            </div>
            <div class="progress-track">
              <div
                class="progress-fill"
                [style.width.%]="signalr.latestProgress()?.percent ?? 5"
              ></div>
            </div>
            <small>{{ signalr.latestProgress()?.message ?? 'Pipeline aşamaları başlatılıyor...' }}</small>
          </div>
        }
      </section>

      @if (result(); as res) {
        <section class="panel result-summary">
          <div class="summary-badges">
            <span class="badge ok">Durum: {{ res.status }}</span>
            <span class="badge" [class.cache]="res.cacheHit">
              {{ res.cacheHit ? 'SHA-256 Önbellek Vuruşu' : 'Taze AI Çevirisi' }}
            </span>
            <span class="badge">Model: {{ res.modelUsed ?? 'Bilinmiyor' }}</span>
            <span class="badge">Sayfa: {{ res.pages.length }}</span>
          </div>
          <a [routerLink]="['/diagnostics']" [queryParams]="{ traceId: res.traceId }" class="trace-link">
            DB Trace İncele ({{ res.traceId.slice(0, 8) }}…) →
          </a>
        </section>

        <app-webtoon-viewer [pages]="res.pages" />
      }
    </div>
  `,
  styles: [
    `
      .studio-page {
        display: flex;
        flex-direction: column;
        gap: 1.25rem;
      }
      .panel {
        padding: 1.25rem;
        border-radius: 14px;
        background: rgba(15, 23, 42, 0.82);
        border: 1px solid rgba(148, 163, 184, 0.2);
      }
      .card-header {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: flex-start;
        gap: 0.75rem;
        margin-bottom: 1rem;
      }
      .card-header h2 {
        margin: 0 0 0.25rem;
        font-size: 1.25rem;
      }
      .subtitle {
        margin: 0;
        color: #94a3b8;
        font-size: 0.9rem;
      }
      .signalr-pill {
        padding: 0.3rem 0.7rem;
        border-radius: 999px;
        font-size: 0.8rem;
        background: rgba(239, 68, 68, 0.16);
        border: 1px solid rgba(239, 68, 68, 0.35);
        color: #fca5a5;
      }
      .signalr-pill.ok {
        background: rgba(16, 185, 129, 0.16);
        border-color: rgba(16, 185, 129, 0.4);
        color: #6ee7b7;
      }
      .form-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
        gap: 0.85rem;
        margin-bottom: 1rem;
      }
      .form-grid label {
        display: flex;
        flex-direction: column;
        gap: 0.35rem;
        font-size: 0.85rem;
        color: #cbd5e1;
      }
      .form-grid input,
      .form-grid select {
        padding: 0.55rem 0.7rem;
        border-radius: 8px;
        border: 1px solid rgba(148, 163, 184, 0.25);
        background: #020617;
        color: #f8fafc;
      }
      .drop-zone {
        border: 2px dashed rgba(96, 165, 250, 0.4);
        border-radius: 12px;
        padding: 1.25rem;
        text-align: center;
        background: rgba(2, 6, 23, 0.55);
        margin-bottom: 1rem;
      }
      .drop-zone.dragging {
        border-color: #38bdf8;
        background: rgba(56, 189, 248, 0.1);
      }
      .drop-title {
        margin: 0 0 0.75rem;
        color: #cbd5e1;
      }
      .file-list {
        list-style: none;
        padding: 0;
        margin: 0.75rem auto 0;
        max-width: 520px;
        text-align: left;
        font-size: 0.85rem;
        color: #94a3b8;
      }
      .actions-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 1rem;
      }
      .btn-primary {
        padding: 0.65rem 1.25rem;
        border-radius: 9px;
        border: none;
        background: #2563eb;
        color: #ffffff;
        font-weight: 600;
        cursor: pointer;
      }
      .btn-primary:disabled {
        opacity: 0.55;
        cursor: not-allowed;
      }
      .btn-secondary {
        padding: 0.5rem 1rem;
        border-radius: 8px;
        border: 1px solid rgba(148, 163, 184, 0.35);
        background: #1e293b;
        color: #f8fafc;
        cursor: pointer;
      }
      .error-banner {
        color: #fca5a5;
        font-size: 0.9rem;
      }
      .progress-box {
        margin-top: 1rem;
        padding: 0.85rem;
        border-radius: 10px;
        background: #020617;
        border: 1px solid rgba(56, 189, 248, 0.25);
      }
      .progress-meta {
        display: flex;
        justify-content: space-between;
        font-size: 0.88rem;
        margin-bottom: 0.4rem;
      }
      .progress-track {
        height: 8px;
        border-radius: 999px;
        background: #1e293b;
        overflow: hidden;
        margin-bottom: 0.4rem;
      }
      .progress-fill {
        height: 100%;
        background: linear-gradient(90deg, #2563eb, #38bdf8);
        transition: width 220ms ease;
      }
      .result-summary {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 0.75rem;
      }
      .summary-badges {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
      }
      .badge {
        padding: 0.3rem 0.65rem;
        border-radius: 8px;
        background: #1e293b;
        font-size: 0.82rem;
      }
      .badge.ok {
        background: rgba(16, 185, 129, 0.2);
        color: #6ee7b7;
      }
      .badge.cache {
        background: rgba(56, 189, 248, 0.2);
        color: #7dd3fc;
      }
      .trace-link {
        color: #60a5fa;
        text-decoration: none;
        font-weight: 500;
      }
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

  readonly selectedFiles = signal<File[]>([]);
  readonly isDragging = signal(false);
  readonly isTranslating = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly result = signal<TranslatePagesResponseDto | null>(null);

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
    if (files.length === 0 || this.isTranslating()) {
      return;
    }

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
