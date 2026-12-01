import { CommonModule, DatePipe } from '@angular/common';
import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ChapterDetailDto, ChapterSummaryDto, TranslatedPageResultDto } from '../../core/models/wbtoon.models';
import { ApiClientService } from '../../core/services/api-client.service';
import { WebtoonViewerComponent } from '../reader/webtoon-viewer.component';

@Component({
  selector: 'app-library',
  standalone: true,
  imports: [CommonModule, FormsModule, DatePipe, WebtoonViewerComponent],
  template: `
    <div class="wb-dock-stack">
      @if (!selectedChapter()) {
        <div class="wb-pane-header">
          <div>
            <h2><i class="ri-book-open-line"></i> ÇEVRİLMİŞ SERİ VE BÖLÜM KÜTÜPHANESİ</h2>
            <p class="wb-sub">Okumak istediğin bölüme tıkla; okuyucu ekranı tam görünüm olarak açılır.</p>
          </div>
          <div class="toolbar-actions">
            <input
              type="search"
              class="wb-input"
              [ngModel]="searchText()"
              (ngModelChange)="searchText.set($event)"
              placeholder="Seri veya bölüm ara..."
            />
            <button type="button" class="wb-btn-secondary" (click)="loadChapters()" data-tip="Bölümleri Yenile">
              <i class="ri-refresh-line"></i> Yenile
            </button>
          </div>
        </div>

        <section class="wb-pane">
          @if (errorMessage(); as err) {
            <div class="wb-banner error">{{ err }}</div>
          }

          @if (isLoading()) {
            <p class="wb-sub">Bölümler yükleniyor...</p>
          } @else if (filteredChapters().length === 0) {
            <p class="wb-sub">Henüz kayıtlı bölüm yok. Görev Merkezinden veya Çeviri Stüdyosundan ilk sayfayı çevir.</p>
          } @else {
            <div class="chapter-grid">
              @for (ch of filteredChapters(); track ch.chapterId) {
                <button type="button" class="chapter-cell" (click)="openChapter(ch.chapterId)">
                  <div class="card-top">
                    <strong>{{ ch.seriesTitle }}</strong>
                    <span class="wb-tag accent">{{ ch.sourceLang }} → {{ ch.targetLang }}</span>
                  </div>
                  <div class="card-sub">Bölüm #{{ ch.chapterNumber }} • {{ ch.totalPages }} sayfa</div>
                  <div class="card-meta">
                    <span class="wb-tag live">{{ ch.status }}</span>
                    <span>{{ ch.createdAt | date: 'short' }}</span>
                  </div>
                </button>
              }
            </div>
          }
        </section>
      } @else {
        <!-- FOCUSED READER COMMAND BAR (HIDES LIBRARY GRID WHILE READING) -->
        <div class="wb-pane-header reader-sticky">
          <div class="reader-title-group">
            <button
              type="button"
              class="wb-btn-secondary"
              (click)="closeReader()"
              data-tip="Kütüphane Listesine Geri Dön"
            >
              <i class="ri-arrow-left-line"></i> Kütüphaneye Dön
            </button>
            <div>
              <h3>{{ selectedChapter()!.seriesTitle }} // BÖLÜM #{{ selectedChapter()!.chapterNumber }}</h3>
              <p class="wb-sub">
                {{ selectedChapter()!.totalPages }} sayfa • {{ selectedChapter()!.sourceLang }} → {{ selectedChapter()!.targetLang }}
              </p>
            </div>
          </div>

          <div class="reader-nav-group">
            <a [href]="apiClient.buildExportUrl(selectedChapter()!.chapterId, 'cbz')" class="wb-btn-secondary" data-tip="CBZ (ComicInfo) İndir">CBZ</a>
            <a [href]="apiClient.buildExportUrl(selectedChapter()!.chapterId, 'pdf')" class="wb-btn-secondary" data-tip="PDF İndir">PDF</a>
            <a [href]="apiClient.buildExportUrl(selectedChapter()!.chapterId, 'psd')" class="wb-btn-secondary" data-tip="2 Katmanlı PSD (8BPS) İndir">PSD</a>
            <button
              type="button"
              class="wb-icon-sq"
              [disabled]="!prevChapterId()"
              (click)="prevChapterId() && openChapter(prevChapterId()!)"
              data-tip="Önceki Bölüm"
              aria-label="Önceki Bölüm"
            >
              <i class="ri-skip-back-line"></i>
            </button>
            <button
              type="button"
              class="wb-icon-sq"
              [disabled]="!nextChapterId()"
              (click)="nextChapterId() && openChapter(nextChapterId()!)"
              data-tip="Sonraki Bölüm"
              aria-label="Sonraki Bölüm"
            >
              <i class="ri-skip-forward-line"></i>
            </button>
          </div>
        </div>

        <app-webtoon-viewer
          [pages]="selectedChapter()!.pages"
          [chapterId]="selectedChapter()!.chapterId"
          (pageUpdated)="onPageUpdated($event)"
        />
      }
    </div>
  `,
  styles: [
    `
      .toolbar-actions, .reader-title-group, .reader-nav-group { display: flex; flex-wrap: wrap; align-items: center; gap: 0.6rem; }
      .reader-sticky { position: sticky; top: 48px; z-index: 25; }
      .chapter-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); border-top: 2px solid var(--wb-border); border-left: 2px solid var(--wb-border); }
      .chapter-cell { text-align: left; padding: 0.95rem; background: var(--wb-elevated-60); border: none; border-right: 2px solid var(--wb-border); border-bottom: 2px solid var(--wb-border); color: var(--wb-ink); cursor: pointer; display: flex; flex-direction: column; gap: 0.45rem; }
      .chapter-cell:hover { background: var(--wb-hover-surface); }
      .card-top, .card-meta { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; }
      .card-sub { font-size: 0.88rem; font-weight: 700; }
      .card-meta { font-size: 0.76rem; color: var(--wb-ink-muted); }
    `,
  ],
})
export class LibraryComponent implements OnInit {
  readonly apiClient = inject(ApiClientService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly chapters = signal<ChapterSummaryDto[]>([]);
  readonly selectedChapter = signal<ChapterDetailDto | null>(null);
  readonly searchText = signal('');
  readonly isLoading = signal(false);
  readonly errorMessage = signal<string | null>(null);

  readonly filteredChapters = computed(() => {
    const q = this.searchText().trim().toLowerCase();
    if (!q) return this.chapters();
    return this.chapters().filter(
      (c) =>
        c.seriesTitle.toLowerCase().includes(q) ||
        String(c.chapterNumber).includes(q) ||
        c.title.toLowerCase().includes(q)
    );
  });

  readonly seriesChapters = computed(() => {
    const current = this.selectedChapter();
    if (!current) return [];
    return this.chapters()
      .filter((c) => c.seriesTitle === current.seriesTitle)
      .sort((a, b) => a.chapterNumber - b.chapterNumber);
  });

  readonly prevChapterId = computed(() => {
    const current = this.selectedChapter();
    if (!current) return null;
    const list = this.seriesChapters();
    const idx = list.findIndex((c) => c.chapterId === current.chapterId);
    return idx > 0 ? list[idx - 1].chapterId : null;
  });

  readonly nextChapterId = computed(() => {
    const current = this.selectedChapter();
    if (!current) return null;
    const list = this.seriesChapters();
    const idx = list.findIndex((c) => c.chapterId === current.chapterId);
    return idx >= 0 && idx < list.length - 1 ? list[idx + 1].chapterId : null;
  });

  ngOnInit(): void {
    void this.loadChapters();
    const initialId = this.route.snapshot.paramMap.get('chapterId');
    if (initialId) void this.openChapter(initialId);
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

  onPageUpdated(updatedPage: TranslatedPageResultDto): void {
    const ch = this.selectedChapter();
    if (!ch) return;
    this.selectedChapter.set({
      ...ch,
      pages: ch.pages.map((p) => (p.pageIndex === updatedPage.pageIndex ? updatedPage : p)),
    });
  }
}
