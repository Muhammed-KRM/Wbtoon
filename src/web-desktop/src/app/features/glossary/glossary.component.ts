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
    <div class="glossary-page">
      <section class="panel">
        <div class="header-row">
          <div>
            <h2>Seriye Özel Akıllı Kelime Havuzu &amp; 3-Yönlü Depolama</h2>
            <p class="subtitle">
              Her seri için Yerel Klasör / MinIO S3 / Google Drive hedefini seçin, kilitli terimlerle çeviri tutarlılığını garanti edin.
            </p>
          </div>
          <button type="button" class="btn-secondary" (click)="loadSeries()">Yenile</button>
        </div>

        <div class="series-bar">
          <label>
            <span>Aktif Seri</span>
            <select [ngModel]="selectedSeriesId()" (ngModelChange)="selectSeries($event)">
              @for (s of seriesList(); track s.id) {
                <option [value]="s.id">{{ s.title }} ({{ s.glossaryTermCount }} terim)</option>
              }
            </select>
          </label>

          <label>
            <span>Yeni Seri Adı</span>
            <input type="text" [(ngModel)]="newSeriesTitle" placeholder="Return of Mount Hua" />
          </label>
          <button type="button" class="btn-secondary" (click)="createSeries()">Seri Oluştur</button>
        </div>

        @if (selectedSeries(); as series) {
          <div class="storage-box">
            <label>
              <span>3-Yönlü Depolama Hedefi</span>
              <select [(ngModel)]="storageTarget">
                <option value="LocalFolder">Yerel Klasör (SafeLocal)</option>
                <option value="CloudR2Minio">Bulut S3 / MinIO (9020)</option>
                <option value="GoogleDrive">Google Drive Klasörü</option>
              </select>
            </label>
            <label class="wide">
              <span>Klasör Yolu veya Drive Klasör ID (Opsiyonel)</span>
              <input type="text" [(ngModel)]="storageFolderRef" placeholder="Varsayılan kök veya Drive ID" />
            </label>
            <button type="button" class="btn-primary" (click)="saveStorage()">Depolamayı Kaydet</button>
          </div>
        }

        @if (statusMessage(); as msg) {
          <div class="status-banner" [class.error]="isError()">{{ msg }}</div>
        }
      </section>

      @if (selectedSeries(); as series) {
        <section class="panel">
          <div class="header-row">
            <h3>Sözlük Terimleri ({{ terms().length }})</h3>
            <div class="btn-group">
              <button type="button" class="btn-secondary" (click)="exportJson()">JSON Dışa Aktar</button>
              <label class="btn-secondary file-btn">
                JSON İçe Aktar
                <input type="file" accept=".json" hidden (change)="importJson($event)" />
              </label>
            </div>
          </div>

          <div class="term-form">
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
            <button type="button" class="btn-primary" (click)="addOrUpdateTerm()">Terim Ekle / Güncelle</button>
          </div>

          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Kaynak Terim</th>
                  <th>Hedef Çeviri</th>
                  <th>Kategori</th>
                  <th>Koruma</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                @for (t of terms(); track t.id) {
                  <tr>
                    <td><strong>{{ t.sourceTerm }}</strong></td>
                    <td>{{ t.targetTerm }}</td>
                    <td>{{ t.category }}</td>
                    <td>
                      <span class="pill" [class.locked]="t.isLocked">
                        {{ t.isLocked ? 'Kilitli' : 'Otomatik' }}
                      </span>
                    </td>
                    <td>
                      <button type="button" class="btn-xs" (click)="deleteTerm(t.id)">Sil</button>
                    </td>
                  </tr>
                } @empty {
                  <tr>
                    <td colspan="5" class="muted">Bu seride henüz sözlük terimi yok.</td>
                  </tr>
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
      .glossary-page { display: flex; flex-direction: column; gap: 1.25rem; }
      .panel { padding: 1.25rem; border-radius: 14px; background: rgba(15, 23, 42, 0.82); border: 1px solid rgba(148, 163, 184, 0.2); }
      .header-row { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 0.75rem; margin-bottom: 1rem; }
      h2, h3 { margin: 0 0 0.25rem; }
      .subtitle, .muted { margin: 0; color: #94a3b8; font-size: 0.88rem; }
      .series-bar, .storage-box, .term-form { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 0.75rem; margin-top: 0.75rem; }
      label { display: flex; flex-direction: column; gap: 0.3rem; font-size: 0.82rem; color: #cbd5e1; }
      label.wide { flex: 1 1 240px; }
      input[type='text'], select { padding: 0.48rem 0.65rem; border-radius: 8px; border: 1px solid rgba(148, 163, 184, 0.25); background: #020617; color: #f8fafc; }
      .lock-check { flex-direction: row; align-items: center; gap: 0.4rem; padding-bottom: 0.45rem; cursor: pointer; }
      .btn-group { display: flex; gap: 0.5rem; }
      .btn-primary { padding: 0.5rem 1rem; border-radius: 8px; border: none; background: #2563eb; color: #fff; font-weight: 600; cursor: pointer; }
      .btn-secondary { padding: 0.48rem 0.85rem; border-radius: 8px; border: 1px solid rgba(148, 163, 184, 0.35); background: #1e293b; color: #f8fafc; cursor: pointer; font-size: 0.85rem; }
      .file-btn { display: inline-flex; align-items: center; }
      .btn-xs { padding: 0.25rem 0.55rem; border-radius: 6px; border: 1px solid rgba(239, 68, 68, 0.4); background: rgba(239, 68, 68, 0.14); color: #fca5a5; cursor: pointer; }
      .table-wrap { margin-top: 1rem; overflow-x: auto; }
      table { width: 100%; border-collapse: collapse; font-size: 0.86rem; }
      th, td { text-align: left; padding: 0.55rem; border-bottom: 1px solid rgba(148, 163, 184, 0.15); }
      .pill { padding: 0.2rem 0.5rem; border-radius: 6px; background: #1e293b; color: #cbd5e1; font-size: 0.76rem; }
      .pill.locked { background: rgba(16, 185, 129, 0.2); color: #6ee7b7; }
      .status-banner { margin-top: 0.85rem; padding: 0.55rem 0.85rem; border-radius: 8px; background: rgba(16, 185, 129, 0.18); color: #6ee7b7; }
      .status-banner.error { background: rgba(239, 68, 68, 0.18); color: #fca5a5; }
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
