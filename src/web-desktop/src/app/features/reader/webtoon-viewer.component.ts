import { CommonModule } from '@angular/common';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import {
  NormalizedTextLayer,
  TextLayerItem,
  TranslatedPageResultDto,
  normalizeTextLayer,
} from '../../core/models/wbtoon.models';
import { ApiClientService } from '../../core/services/api-client.service';

export type ReaderViewMode = 'translated' | 'original' | 'split';

@Component({
  selector: 'app-webtoon-viewer',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <section class="wb-dock-stack">
      <div class="viewer-bar">
        <div class="icon-group" role="group" aria-label="Okuma modu">
          <button
            type="button"
            class="wb-icon-sq"
            [class.active]="viewMode() === 'translated'"
            (click)="viewMode.set('translated')"
            data-tip="Türkçe Çeviri Görünümü"
            aria-label="Türkçe Çeviri"
          >
            <i class="ri-translate-2"></i>
          </button>
          <button
            type="button"
            class="wb-icon-sq"
            [class.active]="viewMode() === 'original'"
            (click)="viewMode.set('original')"
            data-tip="Orijinal Sayfa Görünümü"
            aria-label="Orijinal"
          >
            <i class="ri-image-line"></i>
          </button>
          <button
            type="button"
            class="wb-icon-sq"
            [class.active]="viewMode() === 'split'"
            (click)="viewMode.set('split')"
            data-tip="Yan Yana Karşılaştır"
            aria-label="Yan Yana Karşılaştır"
          >
            <i class="ri-layout-column-line"></i>
          </button>
          <span class="mode-caption">MOD: {{ viewModeLabel() }}</span>
        </div>

        <button
          type="button"
          class="wb-btn-tab"
          [class.active]="showBubbleOverlay()"
          (click)="showBubbleOverlay.set(!showBubbleOverlay())"
          data-tip="Çevrilen Balon Kutularını ve Font/Renk Katmanlarını Göster veya Gizle"
        >
          <i class="ri-focus-3-line"></i>
          Balon Katmanları ({{ totalBubbles() }})
        </button>
      </div>

      <div class="viewer-grid" [class.has-inspector]="selectedLayer() !== null">
        <div class="strip-column" [class.split-mode]="viewMode() === 'split'">
          @for (page of parsedPages(); track page.dto.pageIndex) {
            <div class="strip-row" [class.split-row]="viewMode() === 'split'">
              @if (viewMode() === 'original' || viewMode() === 'split') {
                <div class="strip-frame">
                  @if (viewMode() === 'split') {
                    <span class="frame-badge">ORİJİNAL #{{ page.dto.pageIndex + 1 }}</span>
                  }
                  <img
                    [src]="apiClient.buildStorageUrl(page.dto.rawStorageKey)"
                    [alt]="'Orijinal sayfa ' + (page.dto.pageIndex + 1)"
                    class="strip-image"
                    loading="lazy"
                  />
                </div>
              }

              @if (viewMode() === 'translated' || viewMode() === 'split') {
                <div class="strip-frame">
                  @if (viewMode() === 'split') {
                    <span class="frame-badge tr">TÜRKÇE #{{ page.dto.pageIndex + 1 }}</span>
                  }
                  <img
                    [src]="apiClient.buildStorageUrl(page.dto.translatedStorageKey ?? page.dto.rawStorageKey)"
                    [alt]="'Çevrilmiş sayfa ' + (page.dto.pageIndex + 1)"
                    class="strip-image"
                    loading="lazy"
                  />

                  @if (showBubbleOverlay() && page.dto.width > 0 && page.dto.height > 0) {
                    @for (layer of page.layers; track layer.blockId) {
                      <button
                        type="button"
                        class="bubble-box"
                        [class.selected]="selectedLayer()?.blockId === layer.blockId"
                        [style.left.%]="(layer.bbox[0] / page.dto.width) * 100"
                        [style.top.%]="(layer.bbox[1] / page.dto.height) * 100"
                        [style.width.%]="(layer.bbox[2] / page.dto.width) * 100"
                        [style.height.%]="(layer.bbox[3] / page.dto.height) * 100"
                        (click)="selectLayer(page.dto.pageIndex, layer)"
                        [title]="layer.sourceText + ' -> ' + layer.translatedText"
                      ></button>
                    }
                  }
                </div>
              }
            </div>
          }
        </div>

        @if (selectedLayer(); as layer) {
          <aside class="inspector-dock">
            <div class="wb-pane-header">
              <strong>KATMAN: {{ layer.blockId }}</strong>
              <button type="button" class="wb-btn-secondary" (click)="selectedLayer.set(null)" data-tip="Paneli Kapat">✕</button>
            </div>
            <div class="inspector-body">
              <div>
                <span class="field-lbl">KAYNAK METİN</span>
                <p class="mono-box">{{ layer.sourceText }}</p>
              </div>
              <label class="wb-field">
                <span>TÜRKÇE ÇEVİRİ (DÜZENLE)</span>
                <textarea class="wb-input" rows="3" [(ngModel)]="layer.translatedText"></textarea>
              </label>
              <div class="edit-row">
                <label class="wb-field">
                  <span>Punto (px)</span>
                  <input type="number" class="wb-input" [(ngModel)]="layer.fontSize" min="8" max="120" />
                </label>
                <label class="wb-field">
                  <span>Renk (#hex)</span>
                  <input type="text" class="wb-input" [(ngModel)]="layer.textColor" />
                </label>
              </div>
              <div class="meta-grid">
                <span class="wb-tag">{{ layer.containerType }}</span>
                <span class="wb-tag">{{ layer.fontFamily }} / {{ layer.fontWeight }}</span>
                <span class="wb-tag">Temizlik: {{ layer.inpaintTier }}</span>
              </div>

              @if (chapterId()) {
                <button
                  type="button"
                  class="wb-btn-primary"
                  [disabled]="savingEdit()"
                  (click)="applyLayerEdit()"
                >
                  <i class="ri-refresh-line"></i>
                  {{ savingEdit() ? 'Yeniden Basılıyor...' : 'Yeniden Render Et' }}
                </button>
                @if (editStatus()) {
                  <small class="wb-sub">{{ editStatus() }}</small>
                }
              }
            </div>
          </aside>
        }
      </div>
    </section>
  `,
  styles: [
    `
      .viewer-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.55rem 1rem; background: var(--wb-subbar-30); border-bottom: 2px solid var(--wb-border); }
      .icon-group { display: flex; align-items: center; gap: 0.35rem; }
      .mode-caption { margin-left: 0.45rem; font-family: var(--wb-font-mono); font-size: 0.78rem; font-weight: 700; }
      .viewer-grid { display: grid; grid-template-columns: 1fr; align-items: start; }
      .viewer-grid.has-inspector { grid-template-columns: minmax(0, 1fr) 330px; }
      .strip-column { display: flex; flex-direction: column; align-items: center; gap: 0; background: #141413; padding: 0.5rem; }
      .strip-row { width: 100%; max-width: 820px; display: block; line-height: 0; }
      .strip-row.split-row { max-width: 1400px; display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; }
      .strip-frame { position: relative; width: 100%; line-height: 0; }
      .strip-image { display: block; width: 100%; height: auto; margin: 0; }
      .frame-badge { position: absolute; top: 8px; left: 8px; z-index: 3; padding: 0.25rem 0.5rem; background: #141413; color: #f7f4ec; border: 2px solid #f7f4ec; font-family: var(--wb-font-mono); font-size: 0.72rem; line-height: 1.2; }
      .frame-badge.tr { background: var(--wb-accent-10); border-color: #ffffff; }
      .bubble-box { position: absolute; z-index: 2; border: 2px dashed var(--wb-accent-10); background: rgba(217, 56, 30, 0.14); cursor: pointer; padding: 0; }
      .bubble-box.selected, .bubble-box:hover { border: 2px solid #00a651; background: rgba(0, 166, 81, 0.2); }
      .inspector-dock { position: sticky; top: 106px; background: var(--wb-surface-60); border-left: 2px solid var(--wb-border); border-bottom: 2px solid var(--wb-border); }
      .inspector-body { padding: 0.9rem; display: flex; flex-direction: column; gap: 0.65rem; }
      .edit-row { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; }
      .field-lbl { display: block; font-family: var(--wb-font-mono); font-size: 0.72rem; font-weight: 700; color: var(--wb-ink-muted); margin-bottom: 0.25rem; }
      .mono-box { margin: 0; padding: 0.55rem; border: 2px solid var(--wb-border); background: var(--wb-elevated-60); font-size: 0.85rem; line-height: 1.4; }
      .meta-grid { display: flex; flex-wrap: wrap; gap: 0.35rem; }
      @media (max-width: 960px) { .viewer-grid.has-inspector { grid-template-columns: 1fr; } .inspector-dock { position: static; border-left: none; border-top: 2px solid var(--wb-border); } }
    `,
  ],
})
export class WebtoonViewerComponent {
  readonly apiClient = inject(ApiClientService);
  readonly pages = input.required<TranslatedPageResultDto[]>();
  readonly chapterId = input<string | null>(null);
  readonly pageUpdated = output<TranslatedPageResultDto>();

  readonly viewMode = signal<ReaderViewMode>('translated');
  readonly showBubbleOverlay = signal<boolean>(true);
  readonly selectedLayer = signal<NormalizedTextLayer | null>(null);
  readonly selectedPageIndex = signal<number>(0);
  readonly savingEdit = signal<boolean>(false);
  readonly editStatus = signal<string | null>(null);

  readonly viewModeLabel = computed(() => {
    switch (this.viewMode()) {
      case 'original': return 'ORİJİNAL';
      case 'split': return 'YAN YANA';
      default: return 'TÜRKÇE';
    }
  });

  readonly parsedPages = computed(() =>
    this.pages().map((dto) => ({
      dto,
      layers: this.parseLayers(dto.textLayersJson),
    }))
  );

  readonly totalBubbles = computed(() =>
    this.parsedPages().reduce((acc, item) => acc + item.layers.length, 0)
  );

  selectLayer(pageIndex: number, layer: NormalizedTextLayer): void {
    this.selectedPageIndex.set(pageIndex);
    this.selectedLayer.set({ ...layer });
    this.editStatus.set(null);
  }

  async applyLayerEdit(): Promise<void> {
    const cid = this.chapterId();
    const edited = this.selectedLayer();
    if (!cid || !edited || this.savingEdit()) return;

    const pIdx = this.selectedPageIndex();
    const targetPage = this.parsedPages().find((p) => p.dto.pageIndex === pIdx);
    if (!targetPage) return;

    const merged = targetPage.layers.map((l) => (l.blockId === edited.blockId ? edited : l));
    this.savingEdit.set(true);
    this.editStatus.set(null);
    try {
      const updatedDto = await firstValueFrom(this.apiClient.reRenderPageLayers(cid, pIdx, merged));
      this.pageUpdated.emit(updatedDto);
      this.editStatus.set('Sayfa katmanı tahribatsız olarak yeniden render edildi.');
    } catch (err: unknown) {
      this.editStatus.set(err instanceof Error ? err.message : 'Yeniden render başarısız.');
    } finally {
      this.savingEdit.set(false);
    }
  }

  private parseLayers(rawJson: string | null | undefined): NormalizedTextLayer[] {
    if (!rawJson) return [];
    try {
      const parsed = JSON.parse(rawJson) as TextLayerItem[];
      return Array.isArray(parsed) ? parsed.map((item, idx) => normalizeTextLayer(item, idx)) : [];
    } catch {
      return [];
    }
  }
}
