import { CommonModule, DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ChapterSummaryDto } from '../../core/models/wbtoon.models';
import { ApiClientService } from '../../core/services/api-client.service';

@Component({
  selector: 'app-home-hub',
  standalone: true,
  imports: [CommonModule, RouterLink, DatePipe],
  template: `
    <div class="wb-dock-stack">
      <div class="wb-pane-header">
        <div>
          <h2><i class="ri-compass-discover-line"></i> WBTOON GÖREV MERKEZİ — NE YAPMAK İSTİYORSUN?</h2>
          <p class="wb-sub">
            Yapmak istediğin işlemi seç; her adım üstteki durum çubuğu ve [ ← GERİ ] butonu ile takip edilir.
          </p>
        </div>
        <span class="wb-tag live">{{ chapters().length }} BÖLÜM HAZIR</span>
      </div>

      <!-- 3-COLUMN DOCKED SQUARE ACTION MATRIX -->
      <section class="task-matrix">
        <div class="task-cell">
          <div class="task-head">
            <span class="wb-tag accent">GÖREV 01</span>
            <span class="wb-tag">MOBİL &amp; PC</span>
          </div>
          <div class="task-icon-row">
            <i class="ri-file-upload-line task-big-icon"></i>
            <h3>SAYFA / BÖLÜM DOSYASI ÇEVİR</h3>
          </div>
          <ol class="step-guide">
            <li>Görsel (.png / .jpg / .webp) seç veya sürükle</li>
            <li>Kaynak dili seç (KO / JA / EN) ve başlat</li>
            <li>Türkçe dikey okuyucuda anında oku</li>
          </ol>
          <a routerLink="/studio" class="wb-btn-primary">
            <i class="ri-translate-2"></i> ÇEVİRİ STÜDYOSUNU AÇ
          </a>
        </div>

        <div class="task-cell">
          <div class="task-head">
            <span class="wb-tag accent">GÖREV 02</span>
            <span class="wb-tag">TARAYICI</span>
          </div>
          <div class="task-icon-row">
            <i class="ri-compass-3-line task-big-icon"></i>
            <h3>WEBTOON SİTESİNDEN YAKALA</h3>
          </div>
          <ol class="step-guide">
            <li>Google veya seri bağlantısını tarayıcıya yaz</li>
            <li>Tek bölümü yakala veya Bölüm 1..N kuyruğa ekle</li>
            <li>Kuyruk &amp; İşler ekranından durumu takip et</li>
          </ol>
          <a routerLink="/browser" class="wb-btn-primary">
            <i class="ri-global-line"></i> TARAYICIYI AÇ
          </a>
        </div>

        <div class="task-cell">
          <div class="task-head">
            <span class="wb-tag accent">GÖREV 03</span>
            <span class="wb-tag">MOBİL OKUYUCU</span>
          </div>
          <div class="task-icon-row">
            <i class="ri-book-open-line task-big-icon"></i>
            <h3>KÜTÜPHANEDEN OKUMAYA DEVAM ET</h3>
          </div>
          <ol class="step-guide">
            <li>Çevrilmiş serilerden istediğin bölümü aç</li>
            <li>Türkçe / Orijinal / Yan Yana modu seç</li>
            <li>Balona tıklayıp font ve renk katmanını denetle</li>
          </ol>
          <a routerLink="/library" class="wb-btn-primary">
            <i class="ri-book-read-line"></i> KÜTÜPHANEYİ AÇ ({{ chapters().length }})
          </a>
        </div>
      </section>

      <!-- QUICK RECENT CHAPTERS LEDGER -->
      <section class="wb-pane">
        <div class="ledger-head">
          <h3><i class="ri-history-line"></i> SON ÇEVRİLEN BÖLÜMLER — TEK TIKLA OKU</h3>
          <button type="button" class="wb-btn-secondary" (click)="loadRecent()" data-tip="Listeyi Güncelle">
            <i class="ri-refresh-line"></i> Yenile
          </button>
        </div>

        @if (chapters().length === 0) {
          <p class="wb-sub">Henüz çevrilmiş bölüm yok. Yukarıdan Görev 01 ile ilk sayfanı çevirebilirsin.</p>
        } @else {
          <div class="wb-table-wrap">
            <table class="wb-table">
              <thead>
                <tr>
                  <th>Seri</th>
                  <th>Bölüm</th>
                  <th>Dil</th>
                  <th>Sayfa</th>
                  <th>Tarih</th>
                  <th>Aç</th>
                </tr>
              </thead>
              <tbody>
                @for (ch of chapters().slice(0, 5); track ch.chapterId) {
                  <tr>
                    <td><strong>{{ ch.seriesTitle }}</strong></td>
                    <td>#{{ ch.chapterNumber }}</td>
                    <td>{{ ch.sourceLang }} → {{ ch.targetLang }}</td>
                    <td>{{ ch.totalPages }}</td>
                    <td>{{ ch.createdAt | date: 'short' }}</td>
                    <td>
                      <button type="button" class="wb-btn-secondary" (click)="openChapter(ch.chapterId)">
                        <i class="ri-eye-line"></i> Oku
                      </button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>

      <!-- DESKTOP STATION QUICK TOOLS -->
      <section class="tools-strip">
        <a routerLink="/glossary" class="strip-link" data-tip="Seri terimlerini ve 3-yönlü kaydı yönet">
          <i class="ri-book-mark-line"></i>
          <span>Seri Sözlüğü &amp; Depo</span>
        </a>
        <a routerLink="/queue" class="strip-link" data-tip="Heartbeat ve toplu indirme kuyruğu">
          <i class="ri-list-check-3"></i>
          <span>Kuyruk &amp; İşler</span>
        </a>
        <a routerLink="/settings" class="strip-link" data-tip="6 aşamalı AI modeli & Proxy anahtarları">
          <i class="ri-equalizer-line"></i>
          <span>AI &amp; Proxy Ayarları</span>
        </a>
        <a routerLink="/diagnostics" class="strip-link" data-tip="Adım adım DB Trace, VRAM & sistem hataları">
          <i class="ri-terminal-box-line"></i>
          <span>DB Log &amp; Trace</span>
        </a>
      </section>
    </div>
  `,
  styles: [
    `
      .task-matrix {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        border-bottom: 2px solid var(--wb-border);
      }
      .task-cell {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
        padding: 1.1rem;
        background: var(--wb-surface-60);
        border-right: 2px solid var(--wb-border);
      }
      .task-cell:last-child {
        border-right: none;
      }
      .task-head {
        display: flex;
        justify-content: space-between;
        align-items: center;
      }
      .task-icon-row {
        display: flex;
        align-items: center;
        gap: 0.65rem;
      }
      .task-big-icon {
        font-size: 1.65rem;
        padding: 0.45rem;
        border: 2px solid var(--wb-border);
        background: var(--wb-subbar-30);
      }
      .task-icon-row h3 {
        margin: 0;
        font-size: 0.96rem;
        font-family: var(--wb-font-mono);
      }
      .step-guide {
        margin: 0;
        padding-left: 1.15rem;
        font-size: 0.84rem;
        color: var(--wb-ink-muted);
        line-height: 1.5;
        flex: 1;
      }
      .ledger-head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 0.75rem;
      }
      .ledger-head h3 {
        margin: 0;
        font-family: var(--wb-font-mono);
        font-size: 0.88rem;
      }
      .tools-strip {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        background: var(--wb-subbar-30);
        border-bottom: 2px solid var(--wb-border);
      }
      .strip-link {
        display: flex;
        align-items: center;
        gap: 0.55rem;
        padding: 0.75rem 1rem;
        text-decoration: none;
        color: var(--wb-ink);
        border-right: 2px solid var(--wb-border);
        font-weight: 700;
        font-size: 0.84rem;
      }
      .strip-link:last-child {
        border-right: none;
      }
      .strip-link:hover {
        background: #ffffff;
      }
      @media (max-width: 920px) {
        .task-matrix {
          grid-template-columns: 1fr;
        }
        .task-cell {
          border-right: none;
          border-bottom: 2px solid var(--wb-border);
        }
        .task-cell:last-child {
          border-bottom: none;
        }
        .tools-strip {
          grid-template-columns: repeat(2, 1fr);
        }
      }
    `,
  ],
})
export class HomeHubComponent implements OnInit {
  private readonly apiClient = inject(ApiClientService);
  private readonly router = inject(Router);

  readonly chapters = signal<ChapterSummaryDto[]>([]);

  ngOnInit(): void {
    void this.loadRecent();
  }

  async loadRecent(): Promise<void> {
    try {
      const items = await firstValueFrom(this.apiClient.getChapters());
      this.chapters.set(items);
    } catch {
      // Offline / unit-test mode
    }
  }

  openChapter(chapterId: string): void {
    void this.router.navigate(['/reader', chapterId]);
  }
}
