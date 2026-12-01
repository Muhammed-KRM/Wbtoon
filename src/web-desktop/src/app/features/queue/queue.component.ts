import { CommonModule, DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { DownloadQueueItemDto, TranslationJobDto } from '../../core/models/wbtoon.models';
import { GlossaryQueueService } from '../../core/services/glossary-queue.service';

@Component({
  selector: 'app-queue',
  standalone: true,
  imports: [CommonModule, FormsModule, DatePipe, RouterLink],
  template: `
    <div class="wb-dock-stack">
      <div class="wb-pane-header">
        <div>
          <h2><i class="ri-list-check-3"></i> TOPLU BÖLÜM KUYRUĞU &amp; HEARTBEAT İZLEME</h2>
          <p class="wb-sub">Masaüstü İstasyon: 15 sn Heartbeat durumu, Zombi iş kurtarma ve çoklu bölüm indirme sırası.</p>
        </div>
        <div class="btn-group">
          <a routerLink="/browser" class="wb-btn-secondary" data-tip="Tarayıcı & Yakalama Ekranına Dön">
            <i class="ri-arrow-left-line"></i> Tarayıcı
          </a>
          <button type="button" class="wb-btn-secondary" (click)="recoverZombies()" data-tip="Askıda Kalan İşleri Sıfırla">
            <i class="ri-first-aid-kit-line"></i> Zombi Kurtar
          </button>
          <button type="button" class="wb-icon-sq" (click)="refreshAll()" data-tip="Tümünü Yenile">
            <i class="ri-refresh-line"></i>
          </button>
        </div>
      </div>

      <section class="wb-pane">
        <div class="enqueue-form">
          <input type="text" [(ngModel)]="seriesTitle" placeholder="Seri Adı" />
          <input type="number" [(ngModel)]="chapterStart" min="1" placeholder="Başlangıç" />
          <input type="number" [(ngModel)]="chapterCount" min="1" max="50" placeholder="Adet" />
          <input type="url" [(ngModel)]="sourceUrl" placeholder="Kaynak URL (Opsiyonel)" />
          <button type="button" class="wb-btn-primary" (click)="enqueueBatch()">
            <i class="ri-play-list-add-line"></i> Kuyruğa Ekle
          </button>
        </div>
        @if (statusMessage(); as msg) {
          <div class="wb-banner" style="margin-top: 0.75rem">{{ msg }}</div>
        }
      </section>

      <div class="wb-pane-header">
        <h3><i class="ri-pulse-line"></i> ÇEVİRİ İŞLERİ &amp; HEARTBEAT ({{ jobs().length }})</h3>
      </div>
      <section class="wb-pane">
        <div class="wb-table-wrap">
          <table class="wb-table">
            <thead>
              <tr>
                <th>Seri / Bölüm</th>
                <th>Durum</th>
                <th>İlerleme</th>
                <th>Son Heartbeat</th>
                <th>Retry</th>
              </tr>
            </thead>
            <tbody>
              @for (j of jobs(); track j.id) {
                <tr>
                  <td><strong>{{ j.seriesTitle }}</strong> — Böl. {{ j.chapterNumber }}</td>
                  <td><span class="wb-tag" [class.live]="j.status === 'Completed'">{{ j.status }}</span></td>
                  <td>%{{ j.progressPercent }} • {{ j.currentStageMessage ?? '-' }}</td>
                  <td>{{ (j.lastHeartbeatAt ?? j.createdAt) | date: 'short' }}</td>
                  <td>{{ j.retryCount }}</td>
                </tr>
              } @empty {
                <tr><td colspan="5" class="wb-sub">Kayıtlı çeviri işi yok.</td></tr>
              }
            </tbody>
          </table>
        </div>
      </section>

      <div class="wb-pane-header">
        <h3><i class="ri-download-cloud-2-line"></i> İNDİRME KUYRUĞU ({{ queue().length }})</h3>
      </div>
      <section class="wb-pane">
        <div class="wb-table-wrap">
          <table class="wb-table">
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
                  <td><span class="wb-tag">{{ q.status }}</span></td>
                  <td>{{ q.retryCount }} retry {{ q.lastError ? '• ' + q.lastError : '' }}</td>
                  <td class="ctrl-cell">
                    @if (!q.isPaused) {
                      <button type="button" class="wb-icon-sq" (click)="pause(q.id)" data-tip="Duraklat"><i class="ri-pause-line"></i></button>
                    } @else {
                      <button type="button" class="wb-icon-sq active" (click)="resume(q.id)" data-tip="Devam Et"><i class="ri-play-line"></i></button>
                    }
                    <button type="button" class="wb-icon-sq" (click)="retry(q.id)" data-tip="Tekrar Dene"><i class="ri-restart-line"></i></button>
                  </td>
                </tr>
              } @empty {
                <tr><td colspan="5" class="wb-sub">İndirme kuyruğu boş.</td></tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `,
  styles: [
    `
      .btn-group, .enqueue-form, .ctrl-cell { display: flex; flex-wrap: wrap; gap: 0.5rem; align-items: center; }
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
