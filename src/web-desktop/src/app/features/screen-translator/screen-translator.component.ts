import { CommonModule } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { LiveScreenTranslateResponseDto } from '../../core/models/wbtoon.models';
import { ApiClientService } from '../../core/services/api-client.service';

@Component({
  selector: 'app-screen-translator',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="wb-dock-stack">
      <div class="wb-pane-header">
        <div>
          <h2><i class="ri-screenshot-2-line"></i> BAĞIMSIZ EKRAN ÇEVİRİCİ (WGC &amp; ŞEFFAF OVERLAY)</h2>
          <p class="wb-sub">
            Windows PerMonitorV2 WGC + WS_EX_LAYERED | WS_EX_TRANSPARENT katman ayarları ve canlı kare testi.
          </p>
        </div>
        <span class="wb-tag live">{{ overlayEnabled() ? 'OVERLAY AKTİF' : 'HAZIR' }}</span>
      </div>

      <section class="wb-pane">
        <div class="cfg-grid">
          <label class="wb-field">
            <span>Kaynak Dil</span>
            <select [(ngModel)]="sourceLang">
              <option value="ko">Korece (KO)</option>
              <option value="ja">Japonca (JA)</option>
              <option value="en">İngilizce (EN)</option>
            </select>
          </label>
          <label class="wb-field">
            <span>Tetikleme Kısayolu</span>
            <input type="text" [(ngModel)]="hotkey" />
          </label>
          <label class="wb-field">
            <span>Scroll Debounce (ms)</span>
            <input type="number" [(ngModel)]="debounceMs" min="100" max="2000" step="50" />
          </label>
          <div class="wb-field">
            <span>Tıklama Geçiren Katman</span>
            <button
              type="button"
              class="wb-btn-tab"
              [class.active]="overlayEnabled()"
              (click)="overlayEnabled.set(!overlayEnabled())"
            >
              {{ overlayEnabled() ? 'Açık (WS_EX_TRANSPARENT)' : 'Kapalı' }}
            </button>
          </div>
        </div>

        <div class="wb-drop-zone">
          <input
            #frameInput
            type="file"
            accept=".png,.jpg,.jpeg,.webp"
            hidden
            (change)="onFramePicked($event)"
          />
          <p class="drop-label">Canlı Ekran Karesini Test Et (POST /api/v1/translate/live)</p>
          <button type="button" class="wb-btn-secondary" (click)="frameInput.click()">
            <i class="ri-image-line"></i> Ekran Görüntüsü Seç ve Overlay Üret
          </button>
        </div>

        @if (errorMsg(); as err) {
          <div class="wb-banner error">{{ err }}</div>
        }

        @if (liveResult(); as res) {
          <div class="wb-pane-stone" style="margin-top: 0.75rem">
            <strong>Sonuç:</strong> {{ res.layers.length }} şeffaf kutu •
            {{ res.cacheHit ? 'SHA-256 Önbellek (<300ms)' : 'Taze Çeviri' }} • SHA: {{ res.frameSha256.slice(0, 12) }}
          </div>
          <div class="wb-table-wrap" style="margin-top: 0.65rem">
            <table class="wb-table">
              <thead>
                <tr>
                  <th>Blok</th>
                  <th>BBox [x,y,w,h]</th>
                  <th>Orijinal</th>
                  <th>Türkçe Overlay</th>
                </tr>
              </thead>
              <tbody>
                @for (layer of res.layers; track $index) {
                  <tr>
                    <td>{{ layer.blockId ?? $index }}</td>
                    <td>[{{ layer.bbox.join(', ') }}]</td>
                    <td>{{ layer.sourceText ?? '-' }}</td>
                    <td><strong>{{ layer.translatedText ?? '-' }}</strong></td>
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
      .cfg-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 0.7rem; margin-bottom: 0.9rem; }
      .drop-label { margin: 0 0 0.6rem; font-weight: 700; font-size: 0.9rem; }
    `,
  ],
})
export class ScreenTranslatorComponent {
  private readonly apiClient = inject(ApiClientService);

  sourceLang = 'en';
  hotkey = 'Ctrl+Shift+T';
  debounceMs = 350;
  readonly overlayEnabled = signal(false);
  readonly errorMsg = signal<string | null>(null);
  readonly liveResult = signal<LiveScreenTranslateResponseDto | null>(null);

  async onFramePicked(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    this.errorMsg.set(null);
    try {
      const base64 = await this.readAsDataUrl(file);
      const res = await firstValueFrom(
        this.apiClient.translateLiveScreen({
          imageBase64: base64,
          sourceLang: this.sourceLang,
          targetLang: 'tr',
          seriesTitle: 'DesktopScreenCapture',
        })
      );
      this.liveResult.set(res);
    } catch (err: unknown) {
      this.errorMsg.set(err instanceof Error ? err.message : 'Canlı ekran çevirisi başarısız.');
    }
  }

  private readAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = () => reject(reader.error ?? new Error('Dosya okunamadı.'));
      reader.readAsDataURL(file);
    });
  }
}
