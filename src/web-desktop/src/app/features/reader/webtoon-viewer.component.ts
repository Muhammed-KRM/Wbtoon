import { CommonModule } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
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
  imports: [CommonModule],
  template: `
    <section class="viewer-shell">
      <div class="viewer-toolbar">
        <div class="mode-pills" role="group" aria-label="Okuma modu">
          <button
            type="button"
            class="pill-btn"
            [class.active]="viewMode() === 'translated'"
            (click)="viewMode.set('translated')"
          >
            Türkçe Çeviri
          </button>
          <button
            type="button"
            class="pill-btn"
            [class.active]="viewMode() === 'original'"
            (click)="viewMode.set('original')"
          >
            Orijinal
          </button>
          <button
            type="button"
            class="pill-btn"
            [class.active]="viewMode() === 'split'"
            (click)="viewMode.set('split')"
          >
            Yan Yana Karşılaştır
          </button>
        </div>

        <label class="toggle-chip">
          <input
            type="checkbox"
            [checked]="showBubbleOverlay()"
            (change)="showBubbleOverlay.set(!showBubbleOverlay())"
          />
          <span>Balon Katmanlarını Göster ({{ totalBubbles() }})</span>
        </label>
      </div>

      <div class="viewer-grid" [class.has-inspector]="selectedLayer() !== null">
        <div class="strip-column" [class.split-mode]="viewMode() === 'split'">
          @for (page of parsedPages(); track page.dto.pageIndex) {
            <div class="strip-row" [class.split-row]="viewMode() === 'split'">
              @if (viewMode() === 'original' || viewMode() === 'split') {
                <div class="strip-frame">
                  @if (viewMode() === 'split') {
                    <span class="frame-badge">Orijinal #{{ page.dto.pageIndex + 1 }}</span>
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
                    <span class="frame-badge tr">Türkçe #{{ page.dto.pageIndex + 1 }}</span>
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
                        (mouseenter)="selectedLayer.set(layer)"
                        (click)="selectedLayer.set(layer)"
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
          <aside class="inspector-card">
            <div class="inspector-head">
              <strong>Balon Katmanı: {{ layer.blockId }}</strong>
              <button type="button" class="close-btn" (click)="selectedLayer.set(null)">✕</button>
            </div>
            <div class="inspector-field">
              <span class="label">Kaynak Metin</span>
              <p class="mono-box">{{ layer.sourceText }}</p>
            </div>
            <div class="inspector-field">
              <span class="label">Türkçe Çeviri</span>
              <p class="mono-box highlight">{{ layer.translatedText }}</p>
            </div>
            <div class="meta-pills">
              <span>Konteyner: {{ layer.containerType }}</span>
              <span>Arketip: {{ layer.fontFamily }}</span>
              <span>Ağırlık: {{ layer.fontWeight }}{{ layer.isItalic ? ' / İtalik' : '' }}</span>
              <span>Font: {{ layer.fontSize }}px</span>
              <span class="swatch-pill">
                <i class="swatch" [style.background]="layer.textColor"></i>
                {{ layer.textColor }}
              </span>
              @if (layer.strokeWidth > 0) {
                <span class="swatch-pill">
                  <i class="swatch" [style.background]="layer.strokeColor"></i>
                  Kontur {{ layer.strokeWidth }}px
                </span>
              }
              @if (layer.rotationDeg !== 0) {
                <span>Açı: {{ layer.rotationDeg }}°</span>
              }
              <span>Temizlik: {{ layer.inpaintTier }}</span>
              <span>BBox: [{{ layer.bbox.join(', ') }}]</span>
            </div>
          </aside>
        }
      </div>
    </section>
  `,
  styles: [
    `
      .viewer-shell {
        display: flex;
        flex-direction: column;
        gap: 1rem;
      }
      .viewer-toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
        padding: 0.75rem 1rem;
        border-radius: 12px;
        background: rgba(15, 23, 42, 0.85);
        border: 1px solid rgba(148, 163, 184, 0.2);
      }
      .mode-pills {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
      }
      .pill-btn {
        padding: 0.45rem 0.9rem;
        border-radius: 8px;
        border: 1px solid rgba(148, 163, 184, 0.25);
        background: #0f172a;
        color: #cbd5e1;
        cursor: pointer;
        font-weight: 500;
      }
      .pill-btn.active {
        background: #2563eb;
        border-color: #3b82f6;
        color: #ffffff;
      }
      .toggle-chip {
        display: inline-flex;
        align-items: center;
        gap: 0.5rem;
        font-size: 0.9rem;
        color: #e2e8f0;
        cursor: pointer;
      }
      .viewer-grid {
        display: grid;
        grid-template-columns: 1fr;
        gap: 1rem;
        align-items: start;
      }
      .viewer-grid.has-inspector {
        grid-template-columns: minmax(0, 1fr) 320px;
      }
      @media (max-width: 960px) {
        .viewer-grid.has-inspector {
          grid-template-columns: 1fr;
        }
      }
      .strip-column {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 0;
        background: #020617;
        border-radius: 12px;
        padding: 0.5rem;
        border: 1px solid rgba(148, 163, 184, 0.15);
      }
      .strip-row {
        width: 100%;
        max-width: 820px;
        display: block;
        line-height: 0;
      }
      .strip-row.split-row {
        max-width: 1400px;
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 0.75rem;
      }
      .strip-frame {
        position: relative;
        width: 100%;
        line-height: 0;
      }
      .strip-image {
        display: block;
        width: 100%;
        height: auto;
        margin: 0;
      }
      .frame-badge {
        position: absolute;
        top: 8px;
        left: 8px;
        z-index: 3;
        padding: 0.25rem 0.55rem;
        border-radius: 6px;
        background: rgba(15, 23, 42, 0.85);
        color: #e2e8f0;
        font-size: 0.75rem;
        line-height: 1.2;
      }
      .frame-badge.tr {
        background: rgba(37, 99, 235, 0.9);
      }
      .bubble-box {
        position: absolute;
        z-index: 2;
        border: 2px dashed rgba(56, 189, 248, 0.85);
        background: rgba(56, 189, 248, 0.12);
        cursor: pointer;
        padding: 0;
      }
      .bubble-box.selected,
      .bubble-box:hover {
        border: 2px solid #f59e0b;
        background: rgba(245, 158, 11, 0.22);
      }
      .inspector-card {
        position: sticky;
        top: 1rem;
        padding: 1rem;
        border-radius: 12px;
        background: #0f172a;
        border: 1px solid rgba(56, 189, 248, 0.35);
        display: flex;
        flex-direction: column;
        gap: 0.85rem;
      }
      .inspector-head {
        display: flex;
        justify-content: space-between;
        align-items: center;
      }
      .close-btn {
        background: transparent;
        border: none;
        color: #94a3b8;
        cursor: pointer;
        font-size: 1rem;
      }
      .inspector-field .label {
        display: block;
        font-size: 0.75rem;
        color: #94a3b8;
        margin-bottom: 0.25rem;
      }
      .mono-box {
        margin: 0;
        padding: 0.65rem;
        border-radius: 8px;
        background: #020617;
        font-size: 0.88rem;
        line-height: 1.45;
        color: #e2e8f0;
      }
      .mono-box.highlight {
        border: 1px solid rgba(37, 99, 235, 0.45);
        color: #ffffff;
      }
      .meta-pills {
        display: flex;
        flex-wrap: wrap;
        gap: 0.4rem;
        font-size: 0.75rem;
        color: #94a3b8;
      }
      .meta-pills span {
        padding: 0.2rem 0.5rem;
        border-radius: 6px;
        background: #1e293b;
      }
      .swatch-pill {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
      }
      .swatch {
        display: inline-block;
        width: 10px;
        height: 10px;
        border-radius: 2px;
        border: 1px solid rgba(255, 255, 255, 0.45);
      }
    `,
  ],
})
export class WebtoonViewerComponent {
  readonly apiClient = inject(ApiClientService);
  readonly pages = input.required<TranslatedPageResultDto[]>();

  readonly viewMode = signal<ReaderViewMode>('translated');
  readonly showBubbleOverlay = signal<boolean>(true);
  readonly selectedLayer = signal<NormalizedTextLayer | null>(null);

  readonly parsedPages = computed(() =>
    this.pages().map((dto) => ({
      dto,
      layers: this.parseLayers(dto.textLayersJson),
    }))
  );

  readonly totalBubbles = computed(() =>
    this.parsedPages().reduce((acc, item) => acc + item.layers.length, 0)
  );

  private parseLayers(rawJson: string | null | undefined): NormalizedTextLayer[] {
    if (!rawJson) {
      return [];
    }
    try {
      const parsed = JSON.parse(rawJson) as TextLayerItem[];
      if (!Array.isArray(parsed)) {
        return [];
      }
      return parsed.map((item, idx) => normalizeTextLayer(item, idx));
    } catch {
      return [];
    }
  }
}
