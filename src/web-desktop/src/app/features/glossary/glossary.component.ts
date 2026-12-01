import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import {
  GlossaryTermDto,
  SeriesDto,
  StorageTargetType,
} from '../../core/models/wbtoon.models';
import { GlossaryQueueService } from '../../core/services/glossary-queue.service';

@Component({
  selector: 'app-glossary',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="wb-dock-stack">
      <div class="wb-pane-header">
        <div>
          <h2><i class="ri-book-marked-line"></i> SERİ KELİME HAVUZU &amp; 3-YÖNLÜ DEPOLAMA</h2>
          <p class="wb-sub">Masaüstü İstasyon: Yerel Klasör / MinIO S3 / Google Drive hedefini ve kilitli terimleri yönetin.</p>
        </div>
        <button type="button" class="wb-icon-sq" (click)="loadSeries()" data-tip="Serileri Yenile">
          <i class="ri-refresh-line"></i>
        </button>
      </div>

      <section class="wb-pane">
        <div class="row-flex">
          <label class="wb-field">
            <span>Aktif Seri</span>
            <select [ngModel]="selectedSeriesId()" (ngModelChange)="selectSeries($event)">
              @for (s of seriesList(); track s.id) {
                <option [value]="s.id">{{ s.title }} ({{ s.glossaryTermCount }} terim)</option>
              }
            </select>
          </label>

          <label class="wb-field">
            <span>Yeni Seri Adı</span>
            <input type="text" [(ngModel)]="newSeriesTitle" placeholder="Return of Mount Hua" />
          </label>
          <button type="button" class="wb-btn-secondary" (click)="createSeries()">
            <i class="ri-add-box-line"></i> Seri Oluştur
          </button>
        </div>

        @if (selectedSeries(); as series) {
          <div class="row-flex" style="margin-top: 0.85rem">
            <label class="wb-field">
              <span>3-Yönlü Depolama Hedefi</span>
              <select [(ngModel)]="storageTarget">
                <option value="LocalFolder">Yerel Klasör (SafeLocal)</option>
                <option value="CloudR2Minio">Bulut S3 / MinIO (9020)</option>
                <option value="GoogleDrive">Google Drive Klasörü</option>
              </select>
            </label>
            <label class="wb-field wide">
              <span>Klasör Yolu veya Drive Klasör ID</span>
              <input type="text" [(ngModel)]="storageFolderRef" placeholder="Varsayılan kök veya Drive ID" />
            </label>
            <button type="button" class="wb-btn-primary" (click)="saveStorage()">
              <i class="ri-save-3-line"></i> Depolamayı Kaydet
            </button>
          </div>
        }

        @if (statusMessage(); as msg) {
          <div class="wb-banner" [class.error]="isError()" style="margin-top: 0.75rem">{{ msg }}</div>
        }
      </section>

      @if (selectedSeries(); as series) {
        <div class="wb-pane-header">
          <h3><i class="ri-translate"></i> SÖZLÜK TERİMLERİ ({{ terms().length }})</h3>
          <div class="btn-group">
            <button type="button" class="wb-btn-secondary" (click)="exportJson()" data-tip="JSON İndir">
              <i class="ri-download-line"></i> JSON Dışa Aktar
            </button>
            <label class="wb-btn-secondary" data-tip="JSON Dosyasından Yükle">
              <i class="ri-upload-line"></i> JSON İçe Aktar
              <input type="file" accept=".json" hidden (change)="importJson($event)" />
            </label>
          </div>
        </div>

        <section class="wb-pane">
          <div class="row-flex" style="margin-bottom: 0.9rem">
            <input type="text" [(ngModel)]="termSource" placeholder="Kaynak Terim (ör. Mount Hua Sect)" />
            <input type="text" [(ngModel)]="termTarget" placeholder="Türkçe Karşılık (ör. Hua Dağı Tarikatı)" />
            <select [(ngModel)]="termCategory">
              <option value="Character">Karakter</option>
              <option value="Sect">Tarikat / Klan</option>
              <option value="Skill">Yetenek / Teknik</option>
              <option value="Place">Mekan</option>
            </select>
            <label class="lock-check">
              <input type="checkbox" [(ngModel)]="termLocked" />
              <span>Kilitli (Guard)</span>
            </label>
            <button type="button" class="wb-btn-primary" (click)="addOrUpdateTerm()">
              <i class="ri-lock-2-line"></i> Terim Kaydet
            </button>
          </div>

          <div class="wb-table-wrap">
            <table class="wb-table">
              <thead>
                <tr>
                  <th>Kaynak Terim</th>
                  <th>Hedef Çeviri</th>
                  <th>Kategori</th>
                  <th>Koruma</th>
                  <th>Sil</th>
                </tr>
              </thead>
              <tbody>
                @for (t of terms(); track t.id) {
                  <tr>
                    <td><strong>{{ t.sourceTerm }}</strong></td>
                    <td>{{ t.targetTerm }}</td>
                    <td>{{ t.category }}</td>
                    <td>
                      <span class="wb-tag" [class.live]="t.isLocked">{{ t.isLocked ? 'Kilitli' : 'Otomatik' }}</span>
                    </td>
                    <td>
                      <button type="button" class="wb-icon-sq" (click)="deleteTerm(t.id)" data-tip="Terimi Sil">
                        <i class="ri-delete-bin-line"></i>
                      </button>
                    </td>
                  </tr>
                } @empty {
                  <tr><td colspan="5" class="wb-sub">Bu seride henüz sözlük terimi yok.</td></tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      }
    </div>
  `,
  styles: [
    `
      .row-flex, .btn-group { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 0.65rem; }
      .wide { flex: 1 1 240px; }
      .lock-check { display: inline-flex; align-items: center; gap: 0.35rem; font-size: 0.84rem; font-weight: 700; padding-bottom: 0.4rem; }
    `,
  ],
})
export class GlossaryComponent implements OnInit {
  private readonly api = inject(GlossaryQueueService);

  readonly seriesList = signal<SeriesDto[]>([]);
  readonly selectedSeriesId = signal<string>('');
  readonly selectedSeries = signal<SeriesDto | null>(null);
  readonly terms = signal<GlossaryTermDto[]>([]);
  readonly statusMessage = signal<string | null>(null);
  readonly isError = signal(false);

  newSeriesTitle = '';
  storageTarget: StorageTargetType = 'LocalFolder';
  storageFolderRef = '';
  termSource = '';
  termTarget = '';
  termCategory = 'Character';
  termLocked = true;

  ngOnInit(): void {
    void this.loadSeries();
  }

  async loadSeries(): Promise<void> {
    try {
      const items = await firstValueFrom(this.api.getSeries());
      this.seriesList.set(items);
      if (items.length > 0 && !this.selectedSeriesId()) {
        await this.selectSeries(items[0].id);
      } else if (this.selectedSeriesId()) {
        const match = items.find((s) => s.id === this.selectedSeriesId()) ?? null;
        this.selectedSeries.set(match);
      }
    } catch (err: unknown) {
      this.setStatus(err instanceof Error ? err.message : 'Seriler alınamadı.', true);
    }
  }

  async selectSeries(seriesId: string): Promise<void> {
    this.selectedSeriesId.set(seriesId);
    const match = this.seriesList().find((s) => s.id === seriesId) ?? null;
    this.selectedSeries.set(match);
    if (match) {
      this.storageTarget = match.storageTarget;
      this.storageFolderRef = match.storageFolderRef ?? '';
      const loadedTerms = await firstValueFrom(this.api.getGlossary(seriesId));
      this.terms.set(loadedTerms);
    }
  }

  async createSeries(): Promise<void> {
    if (!this.newSeriesTitle.trim()) return;
    try {
      const created = await firstValueFrom(
        this.api.createOrUpdateSeries(this.newSeriesTitle.trim(), 'ko', 'tr', this.storageTarget, this.storageFolderRef)
      );
      this.newSeriesTitle = '';
      await this.loadSeries();
      await this.selectSeries(created.id);
      this.setStatus(`"${created.title}" serisi oluşturuldu.`, false);
    } catch (err: unknown) {
      this.setStatus(err instanceof Error ? err.message : 'Seri oluşturulamadı.', true);
    }
  }

  async saveStorage(): Promise<void> {
    const id = this.selectedSeriesId();
    if (!id) return;
    try {
      const updated = await firstValueFrom(this.api.updateSeriesStorage(id, this.storageTarget, this.storageFolderRef));
      this.selectedSeries.set(updated);
      this.setStatus(`Depolama hedefi '${updated.storageTarget}' olarak güncellendi.`, false);
    } catch (err: unknown) {
      this.setStatus(err instanceof Error ? err.message : 'Depolama güncellenemedi.', true);
    }
  }

  async addOrUpdateTerm(): Promise<void> {
    const id = this.selectedSeriesId();
    if (!id || !this.termSource.trim() || !this.termTarget.trim()) return;
    try {
      await firstValueFrom(
        this.api.upsertTerm(id, {
          sourceTerm: this.termSource.trim(),
          targetTerm: this.termTarget.trim(),
          category: this.termCategory,
          isLocked: this.termLocked,
        })
      );
      this.termSource = '';
      this.termTarget = '';
      this.terms.set(await firstValueFrom(this.api.getGlossary(id)));
      this.setStatus('Terim sözlüğe kaydedildi.', false);
    } catch (err: unknown) {
      this.setStatus(err instanceof Error ? err.message : 'Terim eklenemedi.', true);
    }
  }

  async deleteTerm(termId: string): Promise<void> {
    const id = this.selectedSeriesId();
    if (!id) return;
    await firstValueFrom(this.api.deleteTerm(id, termId));
    this.terms.set(await firstValueFrom(this.api.getGlossary(id)));
  }

  exportJson(): void {
    const blob = new Blob([JSON.stringify(this.terms(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `glossary-${this.selectedSeries()?.title ?? 'series'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async importJson(event: Event): Promise<void> {
    const id = this.selectedSeriesId();
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!id || !file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Array<{
        sourceTerm: string;
        targetTerm: string;
        category?: string;
        isLocked?: boolean;
      }>;
      const res = await firstValueFrom(
        this.api.importGlossary(
          id,
          parsed.map((p) => ({
            sourceTerm: p.sourceTerm,
            targetTerm: p.targetTerm,
            category: p.category ?? 'Character',
            isLocked: Boolean(p.isLocked),
          }))
        )
      );
      this.terms.set(await firstValueFrom(this.api.getGlossary(id)));
      this.setStatus(`${res.imported} terim içe aktarıldı.`, false);
    } catch (err: unknown) {
      this.setStatus(err instanceof Error ? err.message : 'JSON içe aktarılamadı.', true);
    }
  }

  private setStatus(msg: string, err: boolean): void {
    this.statusMessage.set(msg);
    this.isError.set(err);
  }
}
