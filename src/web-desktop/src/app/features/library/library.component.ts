import { CommonModule, DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ChapterDetailDto, ChapterSummaryDto } from '../../core/models/wbtoon.models';
import { ApiClientService } from '../../core/services/api-client.service';
import { WebtoonViewerComponent } from '../reader/webtoon-viewer.component';

@Component({
  selector: 'app-library',
  standalone: true,
  imports: [CommonModule, FormsModule, DatePipe, WebtoonViewerComponent],
  template: `
    <div class="library-page">
      <section class="panel">
        <div class="header-row">
          <div>
            <h2>Çevrilmiş Seri ve Bölümler</h2>
            <p class="subtitle">PostgreSQL ve yerel depolamada kayıtlı tüm bölümleri açıp okuyun.</p>
          </div>
          <div class="toolbar-actions">
            <input
              type="search"
              [ngModel]="searchText()"
              (ngModelChange)="searchText.set($event)"
              placeholder="Seri veya bölüm ara..."
            />
            <button type="button" class="btn-secondary" (click)="loadChapters()">Yenile</button>
          </div>
        </div>

        @if (errorMessage(); as err) {
          <p class="error-text">{{ err }}</p>
        }

        @if (isLoading()) {
          <p class="muted">Bölümler yükleniyor...</p>
        } @else if (filteredChapters().length === 0) {
          <p class="muted">Henüz kayıtlı bölüm yok. Çeviri Stüdyosu'ndan bir sayfa yükleyin.</p>
        } @else {
          <div class="chapter-grid">
            @for (ch of filteredChapters(); track ch.chapterId) {
              <button
                type="button"
                class="chapter-card"
                [class.active]="selectedChapter()?.chapterId === ch.chapterId"
                (click)="openChapter(ch.chapterId)"
              >
                <div class="card-top">
                  <strong>{{ ch.seriesTitle }}</strong>
                  <span class="badge">{{ ch.sourceLang }} → {{ ch.targetLang }}</span>
                </div>
                <div class="card-sub">Bölüm {{ ch.chapterNumber }} • {{ ch.totalPages }} sayfa</div>
                <div class="card-meta">
                  <span>{{ ch.status }}</span>
                  <span>{{ ch.createdAt | date: 'short' }}</span>
                </div>
              </button>
            }
          </div>
        }
      </section>

      @if (selectedChapter(); as detail) {
        <section class="panel reader-header">
          <div>
            <h3>{{ detail.seriesTitle }} — Bölüm {{ detail.chapterNumber }}</h3>
            <small>{{ detail.totalPages }} sayfa • Dil: {{ detail.sourceLang }} → {{ detail.targetLang }}</small>
          </div>
          <button type="button" class="btn-secondary" (click)="closeReader()">Okuyucuyu Kapat</button>
        </section>

        <app-webtoon-viewer [pages]="detail.pages" />
      }
    </div>
  `,
  styles: [
    `
      .library-page {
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
      .header-row,
      .reader-header {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 0.75rem;
      }
      .header-row h2,
      .reader-header h3 {
        margin: 0 0 0.2rem;
      }
      .subtitle,
      .muted {
        margin: 0;
        color: #94a3b8;
        font-size: 0.9rem;
      }
      .toolbar-actions {
        display: flex;
        gap: 0.5rem;
      }
      .toolbar-actions input {
        padding: 0.45rem 0.75rem;
        border-radius: 8px;
        border: 1px solid rgba(148, 163, 184, 0.25);
        background: #020617;
        color: #f8fafc;
      }
      .btn-secondary {
        padding: 0.45rem 0.9rem;
        border-radius: 8px;
        border: 1px solid rgba(148, 163, 184, 0.35);
        background: #1e293b;
        color: #f8fafc;
        cursor: pointer;
      }
      .chapter-grid {
        margin-top: 1rem;
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
        gap: 0.85rem;
      }
      .chapter-card {
        text-align: left;
        padding: 0.95rem;
        border-radius: 12px;
        background: #020617;
        border: 1px solid rgba(148, 163, 184, 0.2);
        color: #f8fafc;
        cursor: pointer;
        display: flex;
        flex-direction: column;
        gap: 0.45rem;
      }
      .chapter-card.active,
      .chapter-card:hover {
        border-color: #3b82f6;
        background: rgba(30, 41, 59, 0.75);
      }
      .card-top,
      .card-meta {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 0.5rem;
      }
      .card-sub {
        color: #cbd5e1;
        font-size: 0.9rem;
      }
      .card-meta {
        font-size: 0.78rem;
        color: #94a3b8;
      }
      .badge {
        padding: 0.2rem 0.45rem;
        border-radius: 6px;
        background: rgba(37, 99, 235, 0.22);
        color: #93c5fd;
        font-size: 0.75rem;
      }
      .error-text {
        color: #fca5a5;
        margin-top: 0.75rem;
      }
    `,
  ],
})
export class LibraryComponent implements OnInit {
  private readonly apiClient = inject(ApiClientService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly chapters = signal<ChapterSummaryDto[]>([]);
  readonly selectedChapter = signal<ChapterDetailDto | null>(null);
  readonly searchText = signal('');
  readonly isLoading = signal(false);
  readonly errorMessage = signal<string | null>(null);

  readonly filteredChapters = computed(() => {
    const q = this.searchText().trim().toLowerCase();
    if (!q) {
      return this.chapters();
    }
    return this.chapters().filter(
      (c) =>
        c.seriesTitle.toLowerCase().includes(q) ||
        String(c.chapterNumber).includes(q) ||
        c.title.toLowerCase().includes(q)
    );
  });

  ngOnInit(): void {
    void this.loadChapters();
    const initialId = this.route.snapshot.paramMap.get('chapterId');
    if (initialId) {
      void this.openChapter(initialId);
    }
  }

  async loadChapters(): Promise<void> {
    this.isLoading.set(true);
    this.errorMessage.set(null);
    try {
      const items = await firstValueFrom(this.apiClient.getChapters());
      this.chapters.set(items);
    } catch (err: unknown) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Bölümler alınamadı.');
    } finally {
      this.isLoading.set(false);
    }
  }

  async openChapter(chapterId: string): Promise<void> {
    this.errorMessage.set(null);
    try {
      const detail = await firstValueFrom(this.apiClient.getChapterDetail(chapterId));
      this.selectedChapter.set(detail);
      void this.router.navigate(['/reader', chapterId], { replaceUrl: true });
    } catch (err: unknown) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Bölüm detayı yüklenemedi.');
    }
  }

  closeReader(): void {
    this.selectedChapter.set(null);
    void this.router.navigate(['/library']);
  }
}
