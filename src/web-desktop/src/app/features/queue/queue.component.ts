import { CommonModule, DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { DownloadQueueItemDto, TranslationJobDto } from '../../core/models/wbtoon.models';
import { GlossaryQueueService } from '../../core/services/glossary-queue.service';

@Component({
  selector: 'app-queue',
  standalone: true,
  imports: [CommonModule, FormsModule, DatePipe],
  template: `
    <div class="queue-page">
      <section class="panel">
        <div class="header-row">
          <div>
            <h2>Toplu Bölüm Kuyruğu &amp; Heartbeat İzleme</h2>
            <p class="subtitle">
              15 saniyelik Heartbeat durumu, Zombi iş kurtarma ve çoklu bölüm indirme sırasını (Duraklat / Devam / Yeniden Dene) yönetin.
            </p>
          </div>
          <div class="btn-group">
            <button type="button" class="btn-secondary" (click)="recoverZombies()">Zombi İşleri Kurtar</button>
            <button type="button" class="btn-primary" (click)="refreshAll()">Yenile</button>
          </div>
        </div>

        <div class="enqueue-form">
          <input type="text" [(ngModel)]="seriesTitle" placeholder="Seri Adı" />
          <input type="number" [(ngModel)]="chapterStart" min="1" placeholder="Bölüm Başlangıç" />
          <input type="number" [(ngModel)]="chapterCount" min="1" max="50" placeholder="Bölüm Adedi" />
          <input type="url" [(ngModel)]="sourceUrl" placeholder="Kaynak URL (Opsiyonel)" />
          <button type="button" class="btn-primary" (click)="enqueueBatch()">Kuyruğa Ekle</button>
        </div>

        @if (statusMessage(); as msg) {
          <div class="status-banner">{{ msg }}</div>
        }
      </section>

      <section class="panel">
        <h3>Çeviri İşleri &amp; Heartbeat ({{ jobs().length }})</h3>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Seri / Bölüm</th>
                <th>Durum</th>
                <th>İlerleme</th>
                <th>Son Heartbeat</th>
                <th>Yeniden</th>
              </tr>
            </thead>
            <tbody>
              @for (j of jobs(); track j.id) {
                <tr>
                  <td><strong>{{ j.seriesTitle }}</strong> — Böl. {{ j.chapterNumber }}</td>
                  <td><span class="pill" [class.ok]="j.status === 'Completed'">{{ j.status }}</span></td>
                  <td>%{{ j.progressPercent }} • {{ j.currentStageMessage ?? '-' }}</td>
                  <td>{{ (j.lastHeartbeatAt ?? j.createdAt) | date: 'short' }}</td>
                  <td>{{ j.retryCount }}</td>
                </tr>
              } @empty {
                <tr><td colspan="5" class="muted">Kayıtlı çeviri işi yok.</td></tr>
              }
            </tbody>
          </table>
        </div>
      </section>

      <section class="panel">
        <h3>İndirme Kuyruğu ({{ queue().length }})</h3>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Seri / Bölüm</th>
                <th>Mod</th>
                <th>Durum</th>
                <th>Hata / Retry</th>
                <th>Kontrol</th>
              </tr>
            </thead>
            <tbody>
              @for (q of queue(); track q.id) {
                <tr>
                  <td><strong>{{ q.seriesTitle }}</strong> — Böl. {{ q.chapterNumber }}</td>
                  <td>{{ q.captureMode }}</td>
                  <td><span class="pill">{{ q.status }}</span></td>
                  <td>{{ q.retryCount }} retry {{ q.lastError ? '• ' + q.lastError : '' }}</td>
                  <td class="ctrl-cell">
                    @if (!q.isPaused) {
                      <button type="button" class="btn-xs" (click)="pause(q.id)">Duraklat</button>
                    } @else {
                      <button type="button" class="btn-xs ok" (click)="resume(q.id)">Devam Et</button>
                    }
                    <button type="button" class="btn-xs" (click)="retry(q.id)">Tekrar</button>
                  </td>
                </tr>
              } @empty {
                <tr><td colspan="5" class="muted">İndirme kuyruğu boş.</td></tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `,
  styles: [
    `
      .queue-page { display: flex; flex-direction: column; gap: 1.25rem; }
      .panel { padding: 1.25rem; border-radius: 14px; background: rgba(15, 23, 42, 0.82); border: 1px solid rgba(148, 163, 184, 0.2); }
      .header-row { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 0.75rem; margin-bottom: 1rem; }
      h2, h3 { margin: 0 0 0.25rem; }
      .subtitle, .muted { margin: 0; color: #94a3b8; font-size: 0.88rem; }
      .btn-group, .enqueue-form, .ctrl-cell { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
      .enqueue-form input { padding: 0.48rem 0.65rem; border-radius: 8px; border: 1px solid rgba(148, 163, 184, 0.25); background: #020617; color: #f8fafc; }
      .btn-primary { padding: 0.5rem 1rem; border-radius: 8px; border: none; background: #2563eb; color: #fff; font-weight: 600; cursor: pointer; }
      .btn-secondary { padding: 0.48rem 0.85rem; border-radius: 8px; border: 1px solid rgba(148, 163, 184, 0.35); background: #1e293b; color: #f8fafc; cursor: pointer; }
      .btn-xs { padding: 0.25rem 0.55rem; border-radius: 6px; border: 1px solid rgba(148, 163, 184, 0.3); background: #1e293b; color: #e2e8f0; cursor: pointer; font-size: 0.78rem; }
      .btn-xs.ok { border-color: rgba(16, 185, 129, 0.4); color: #6ee7b7; }
      .table-wrap { margin-top: 0.85rem; overflow-x: auto; }
      table { width: 100%; border-collapse: collapse; font-size: 0.85rem; }
      th, td { text-align: left; padding: 0.55rem; border-bottom: 1px solid rgba(148, 163, 184, 0.15); }
      .pill { padding: 0.2rem 0.5rem; border-radius: 6px; background: #1e293b; color: #cbd5e1; font-size: 0.76rem; }
      .pill.ok { background: rgba(16, 185, 129, 0.2); color: #6ee7b7; }
      .status-banner { margin-top: 0.85rem; padding: 0.55rem 0.85rem; border-radius: 8px; background: rgba(56, 189, 248, 0.16); color: #7dd3fc; }
    `,
  ],
})
export class QueueComponent implements OnInit {
  private readonly api = inject(GlossaryQueueService);

  readonly jobs = signal<TranslationJobDto[]>([]);
  readonly queue = signal<DownloadQueueItemDto[]>([]);
  readonly statusMessage = signal<string | null>(null);

  seriesTitle = 'Return of Mount Hua';
  chapterStart = 1;
  chapterCount = 1;
  sourceUrl = '';

  ngOnInit(): void {
    void this.refreshAll();
  }

  async refreshAll(): Promise<void> {
    const [jobList, queueList] = await Promise.all([
      firstValueFrom(this.api.getJobs(40)),
      firstValueFrom(this.api.getQueue(80)),
    ]);
    this.jobs.set(jobList);
    this.queue.set(queueList);
  }

  async recoverZombies(): Promise<void> {
    const res = await firstValueFrom(this.api.recoverZombies(60));
    this.statusMessage.set(`${res.recovered} adet askıda kalan (zombie) iş kurtarıldı.`);
    await this.refreshAll();
  }

  async enqueueBatch(): Promise<void> {
    const count = Math.max(1, Math.min(50, Number(this.chapterCount) || 1));
    const start = Number(this.chapterStart) || 1;
    const items = Array.from({ length: count }, (_, idx) => ({
      seriesTitle: this.seriesTitle.trim() || 'Untitled Series',
      chapterNumber: start + idx,
      sourceUrl: this.sourceUrl.trim() || null,
      captureMode: 'dom_network',
    }));
    const created = await firstValueFrom(this.api.enqueueDownloads(items));
    this.statusMessage.set(`${created.length} bölüm indirme kuyruğuna eklendi.`);
    await this.refreshAll();
  }

  async pause(id: string): Promise<void> {
    await firstValueFrom(this.api.pauseDownload(id));
    await this.refreshAll();
  }

  async resume(id: string): Promise<void> {
    await firstValueFrom(this.api.resumeDownload(id));
    await this.refreshAll();
  }

  async retry(id: string): Promise<void> {
    await firstValueFrom(this.api.retryDownload(id));
    await this.refreshAll();
  }
}
