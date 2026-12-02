import { CommonModule } from '@angular/common';
import { Component, ElementRef, OnDestroy, OnInit, ViewChild, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  BrowserInspectResponseDto,
  DownloadQueueItemDto,
  EnqueueChapterDownloadItem,
  TranslatePagesResponseDto,
} from '../../core/models/wbtoon.models';
import { ApiClientService } from '../../core/services/api-client.service';
import { GlossaryQueueService } from '../../core/services/glossary-queue.service';
import { WebtoonViewerComponent } from '../reader/webtoon-viewer.component';

@Component({
  selector: 'app-browser-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, WebtoonViewerComponent],
  template: `
    <div class="wb-dock-stack">
      @if (translatedResult(); as trRes) {
        <div class="wb-pane-header">
          <div class="nav-controls">
            <button type="button" class="wb-btn-secondary" (click)="translatedResult.set(null)">
              <i class="ri-arrow-left-line"></i> Tarayıcıya Dön
            </button>
            <span class="wb-tag live">{{ trRes.status }}</span>
            <span class="wb-tag">{{ trRes.pages.length }} sayfa çevrildi</span>
          </div>
          <a routerLink="/library" class="wb-btn-secondary">Kütüphaneyi Aç →</a>
        </div>
        <app-webtoon-viewer [pages]="trRes.pages" [chapterId]="trRes.chapterId" />
      } @else {
        <!-- EMBEDDED BROWSER ADDRESS BAR -->
        <div class="wb-pane-header">
          <div class="nav-controls">
            <button type="button" class="wb-icon-sq" [disabled]="!canNavBack()" (click)="navBack()" data-tip="Önceki Sayfa">
              <i class="ri-arrow-left-line"></i>
            </button>
            <button type="button" class="wb-icon-sq" [disabled]="!canNavForward()" (click)="navForward()" data-tip="Sonraki Sayfa">
              <i class="ri-arrow-right-line"></i>
            </button>
            <button type="button" class="wb-icon-sq" (click)="navigate(targetUrl)" data-tip="Sayfayı Yenile">
              <i class="ri-refresh-line"></i>
            </button>
            <strong>{{ pageState()?.title ?? 'Gömülü Tarayıcı' }}</strong>
          </div>
          <div class="nav-controls">
            <button type="button" class="wb-btn-secondary" (click)="showRangeAndAdvanced.set(!showRangeAndAdvanced())">
              <i class="ri-settings-3-line"></i> Çoklu Bölüm
            </button>
            <a routerLink="/queue" class="wb-btn-secondary"><i class="ri-list-check-2"></i> Kuyruk ({{ queueItems().length }})</a>
          </div>
        </div>

        <section class="wb-pane">
          <div class="url-row">
            <input
              type="text"
              class="wb-input"
              [(ngModel)]="targetUrl"
              (keyup.enter)="navigate(targetUrl)"
              aria-label="Tarayıcı URL"
              placeholder="Webtoon adresi (ör. https://xkcd.com) veya aranacak seri..."
            />
            <button type="button" class="wb-btn-primary" (click)="navigate(targetUrl)" [disabled]="busy()">
              <i class="ri-search-line"></i> GİT
            </button>
            <button type="button" class="wb-icon-sq" (click)="setGoogleHome()" data-tip="Başlangıç Sayfası">
              <i class="ri-home-4-line"></i>
            </button>
            <a [href]="targetUrl" target="_blank" rel="noopener noreferrer" class="wb-icon-sq" data-tip="Yeni Chrome Sekmesinde Aç">
              <i class="ri-external-link-line"></i>
            </a>
          </div>

          @if (showRangeAndAdvanced()) {
            <div class="meta-row">
              <label class="wb-field"><span>Seri Adı</span><input type="text" [(ngModel)]="seriesTitle" /></label>
              <label class="wb-field"><span>Kaynak Dil</span>
                <select [(ngModel)]="sourceLang">
                  <option value="ko">Korece (KO)</option>
                  <option value="ja">Japonca (JA)</option>
                  <option value="en">İngilizce (EN)</option>
                </select>
              </label>
              <label class="wb-field"><span>Başlangıç</span><input type="number" [(ngModel)]="startChapter" min="1" /></label>
              <label class="wb-field"><span>Bitiş</span><input type="number" [(ngModel)]="endChapter" min="1" /></label>
            </div>
            <div class="nav-controls" style="margin-bottom: 0.65rem">
              <button type="button" class="wb-btn-secondary" (click)="enqueueSeriesRange()" [disabled]="busy()">
                <i class="ri-play-list-add-line"></i> Seri Bölümlerini Kuyruğa Ekle
              </button>
            </div>
          }

          @if (safetyAlert()) {
            <div class="wb-banner error" role="alert" style="margin-bottom: 0.7rem">
              <i class="ri-shield-keyhole-line"></i>
              <strong> Güvenlik / Doğrulama Kapısı:</strong> {{ safetyAlert() }}
              <button type="button" class="wb-btn-secondary" style="margin-left: 0.6rem" (click)="viewTab.set('tabshare')">
                <i class="ri-tv-2-line"></i> Açık Sekmeyi Yansıt Moduna Geç →
              </button>
            </div>
          }

          <!-- 3 VIEWPORT MODES -->
          <div class="wb-task-tabs" role="tablist">
            <button type="button" class="wb-task-tab" [class.active]="viewTab() === 'page'" (click)="viewTab.set('page')">
              <i class="ri-window-line"></i>
              <span>01 // WEB SAYFASI GÖRÜNÜMÜ</span>
            </button>
            <button type="button" class="wb-task-tab" [class.active]="viewTab() === 'strips'" (click)="viewTab.set('strips')">
              <i class="ri-image-2-line"></i>
              <span>02 // GÖRSEL YAKALAYICI ({{ pageState()?.images?.length ?? 0 }})</span>
            </button>
            <button type="button" class="wb-task-tab" [class.active]="viewTab() === 'tabshare'" (click)="viewTab.set('tabshare')">
              <i class="ri-tv-2-line"></i>
              <span>03 // AÇIK SEKMEYİ CANLI YANSIT</span>
            </button>
          </div>

          @if (viewTab() === 'page') {
            <div class="wb-browser-viewport">
              @if (pageState()?.links?.length) {
                <div class="wb-link-bar">
                  @for (lnk of pageState()!.links.slice(0, 18); track lnk.url) {
                    <button
                      type="button"
                      class="wb-tag"
                      [class.accent]="lnk.isChapterLink"
                      (click)="navigate(lnk.url)"
                      style="cursor: pointer"
                    >
                      {{ lnk.text }}
                    </button>
                  }
                </div>
              }
              <iframe
                class="wb-browser-iframe"
                sandbox="allow-scripts"
                [srcdoc]="safeSrcDoc()"
                title="Wbtoon Gömülü Tarayıcı Penceresi"
              ></iframe>
            </div>
          }

          @if (viewTab() === 'strips') {
            <div style="padding-top: 0.85rem">
              <div class="nav-controls">
                <button
                  type="button"
                  class="wb-btn-primary"
                  [disabled]="busy() || selectedImageUrls().length === 0"
                  (click)="translateSelectedImages()"
                >
                  <i class="ri-translate-2"></i>
                  {{ busy() ? 'İndirilip Çevriliyor...' : 'Seçili Görselleri Türkçeye Çevir (' + selectedImageUrls().length + ')' }}
                </button>
                <button type="button" class="wb-btn-secondary" (click)="selectAllImages()">Tümünü Seç / Kaldır</button>
              </div>
              <div class="wb-strip-preview-grid">
                @for (img of pageState()?.images ?? []; track img.url) {
                  <button
                    type="button"
                    class="wb-strip-card"
                    [class.selected]="isSelected(img.url)"
                    (click)="toggleImage(img.url)"
                  >
                    <img [src]="apiClient.buildBrowserImageProxyUrl(img.url, pageState()?.finalUrl)" [alt]="img.alt ?? 'Sayfa'" loading="lazy" />
                    <small>#{{ img.index + 1 }} • {{ img.alt || 'Panel' }}</small>
                  </button>
                } @empty {
                  <p class="wb-sub">Bu sayfada henüz yakalanabilir görsel bulunmadı. Önce yukarıdan bir webtoon bölüm URL'sine git veya Sekme 03 ile canlı yansıt.</p>
                }
              </div>
            </div>
          }

          @if (viewTab() === 'tabshare') {
            <div style="padding-top: 0.85rem">
              <div class="nav-controls" style="margin-bottom: 0.75rem">
                @if (!shareActive()) {
                  <button type="button" class="wb-btn-primary" (click)="startTabShare()">
                    <i class="ri-tv-2-line"></i> Yan Chrome Sekmesini Seç ve Buraya Yansıt
                  </button>
                } @else {
                  <button type="button" class="wb-btn-primary" (click)="captureLiveVideoFrame()">
                    <i class="ri-camera-lens-line"></i> Ekrandaki Sayfayı Yakala ({{ capturedFiles().length }})
                  </button>
                  <button
                    type="button"
                    class="wb-btn-secondary"
                    [disabled]="busy() || capturedFiles().length === 0"
                    (click)="translateCapturedFrames()"
                  >
                    <i class="ri-translate-2"></i> Yakalananları Türkçeye Çevir
                  </button>
                  <button type="button" class="wb-btn-danger" (click)="stopTabShare()">Yayını Durdur</button>
                }
              </div>
              <video #shareVideo class="wb-live-video-box" autoplay playsinline muted></video>
            </div>
          }

          @if (statusMessage()) {
            <div class="wb-sub" style="margin-top: 0.65rem"><i class="ri-information-line"></i> {{ statusMessage() }}</div>
          }
        </section>
      }
    </div>
  `,
  styles: [
    `
      .nav-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 0.45rem; }
      .url-row { display: grid; grid-template-columns: 1fr auto auto auto; gap: 0.45rem; margin-bottom: 0.75rem; }
      .meta-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 0.55rem; margin-bottom: 0.65rem; }
      @media (max-width: 860px) { .url-row { grid-template-columns: 1fr; } }
    `,
  ],
})
export class BrowserWorkspaceComponent implements OnInit, OnDestroy {
  readonly apiClient = inject(ApiClientService);
  private readonly queueService = inject(GlossaryQueueService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly route = inject(ActivatedRoute);

  @ViewChild('shareVideo') shareVideoRef?: ElementRef<HTMLVideoElement>;

  targetUrl = 'https://www.google.com';
  seriesTitle = 'Return of the Crazy Demon';
  sourceLang = 'en';
  startChapter = 222;
  endChapter = 223;

  readonly showRangeAndAdvanced = signal(false);
  readonly viewTab = signal<'page' | 'strips' | 'tabshare'>('page');
  readonly busy = signal(false);
  readonly safetyAlert = signal<string | null>(null);
  readonly statusMessage = signal('Gömülü tarayıcı hazır. Bir URL yazıp GİT butonuna bas.');
  readonly queueItems = signal<DownloadQueueItemDto[]>([]);
  readonly pageState = signal<BrowserInspectResponseDto | null>(null);
  readonly safeSrcDoc = signal<SafeHtml>('');
  readonly selectedImageUrls = signal<string[]>([]);
  readonly translatedResult = signal<TranslatePagesResponseDto | null>(null);
  readonly shareActive = signal(false);
  readonly capturedFiles = signal<File[]>([]);

  private navHistory: string[] = [];
  private navIdx = -1;
  private mediaStream: MediaStream | null = null;

  private readonly messageListener = (ev: MessageEvent) => {
    const data = ev.data as { type?: string; url?: string } | null;
    if (data?.type === 'wbtoon-nav' && data.url) {
      void this.navigate(data.url);
    }
  };

  ngOnInit(): void {
    if (typeof window !== 'undefined') window.addEventListener('message', this.messageListener);
    void this.refreshQueue();
    const initialUrl = this.route.snapshot.queryParamMap.get('url');
    if (initialUrl?.trim()) this.targetUrl = initialUrl.trim();
    void this.navigate(this.targetUrl);
  }

  ngOnDestroy(): void {
    if (typeof window !== 'undefined') window.removeEventListener('message', this.messageListener);
    this.stopTabShare();
  }

  canNavBack(): boolean { return this.navIdx > 0; }
  canNavForward(): boolean { return this.navIdx >= 0 && this.navIdx < this.navHistory.length - 1; }
  navBack(): void { if (this.canNavBack()) void this.navigate(this.navHistory[--this.navIdx], false); }
  navForward(): void { if (this.canNavForward()) void this.navigate(this.navHistory[++this.navIdx], false); }

  setGoogleHome(): void {
    this.targetUrl = 'https://www.google.com';
    this.safetyAlert.set(null);
    void this.navigate(this.targetUrl);
  }

  reportSafetyBlocked(reasonDetail: string): void {
    this.safetyAlert.set(reasonDetail);
    this.statusMessage.set('Otomasyon güvenlik kapısı nedeniyle durduruldu.');
  }

  async navigate(urlOrQuery: string, pushHistory = true): Promise<void> {
    const q = (urlOrQuery || 'https://www.google.com').trim();
    this.targetUrl = q;
    this.safetyAlert.set(null);
    this.busy.set(true);
    try {
      const res = await firstValueFrom(this.apiClient.inspectBrowserUrl(q));
      this.pageState.set(res);
      this.targetUrl = res.finalUrl || q;
      this.safeSrcDoc.set(this.sanitizer.bypassSecurityTrustHtml(res.sanitizedHtml));
      this.selectedImageUrls.set(res.images.map((i) => i.url));
      if (pushHistory) {
        this.navHistory = [...this.navHistory.slice(0, this.navIdx + 1), this.targetUrl];
        this.navIdx = this.navHistory.length - 1;
      }
      if (res.safetyBlocked) {
        this.reportSafetyBlocked(res.safetyReason ?? 'Doğrulama kapısı algılandı.');
      } else {
        this.statusMessage.set(`${res.title} (${res.images.length} görsel, ${res.links.length} bağlantı)`);
      }
    } catch {
      this.statusMessage.set('Sayfa tarayıcı köprüsünden alınamadı; URL veya "Açık Sekmeyi Canlı Yansıt" modunu dene.');
    } finally {
      this.busy.set(false);
    }
  }

  isSelected(url: string): boolean { return this.selectedImageUrls().includes(url); }

  toggleImage(url: string): void {
    this.selectedImageUrls.update((curr) => (curr.includes(url) ? curr.filter((u) => u !== url) : [...curr, url]));
  }

  selectAllImages(): void {
    const all = this.pageState()?.images.map((i) => i.url) ?? [];
    this.selectedImageUrls.set(this.selectedImageUrls().length === all.length ? [] : all);
  }

  async translateSelectedImages(): Promise<void> {
    const urls = this.selectedImageUrls();
    if (urls.length === 0 || this.busy()) return;
    this.busy.set(true);
    try {
      const res = await firstValueFrom(
        this.apiClient.translateRemoteImages({
          pageUrl: this.pageState()?.finalUrl ?? this.targetUrl,
          imageUrls: urls,
          seriesTitle: this.seriesTitle,
          chapterNumber: this.startChapter,
          sourceLang: this.sourceLang,
          targetLang: 'tr',
          profile: 'StudioQuality',
        })
      );
      this.translatedResult.set(res);
    } catch (err: unknown) {
      this.statusMessage.set(err instanceof Error ? err.message : 'Görseller çevrilemedi.');
    } finally {
      this.busy.set(false);
    }
  }

  async startTabShare(): Promise<void> {
    try {
      this.mediaStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      this.shareActive.set(true);
      const video = this.shareVideoRef?.nativeElement;
      if (video) video.srcObject = this.mediaStream;
      this.statusMessage.set('Canlı sekme yayını bağlandı. Sayfayı kaydırıp "Ekrandaki Sayfayı Yakala" butonuna bas.');
    } catch {
      this.statusMessage.set('Sekme paylaşımı iptal edildi veya izin verilmedi.');
    }
  }

  stopTabShare(): void {
    this.mediaStream?.getTracks().forEach((t) => t.stop());
    this.mediaStream = null;
    this.shareActive.set(false);
  }

  captureLiveVideoFrame(): void {
    const video = this.shareVideoRef?.nativeElement;
    if (!video || video.videoWidth === 0) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d')?.drawImage(video, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const idx = this.capturedFiles().length + 1;
      const file = new File([blob], `tab_capture_${idx}.png`, { type: 'image/png' });
      this.capturedFiles.update((prev) => [...prev, file]);
    }, 'image/png');
  }

  async translateCapturedFrames(): Promise<void> {
    const files = this.capturedFiles();
    if (files.length === 0 || this.busy()) return;
    this.busy.set(true);
    try {
      const res = await firstValueFrom(
        this.apiClient.translatePages({
          files,
          seriesTitle: this.seriesTitle,
          chapterNumber: this.startChapter,
          sourceLang: this.sourceLang,
          targetLang: 'tr',
          profile: 'StudioQuality',
        })
      );
      this.translatedResult.set(res);
    } finally {
      this.busy.set(false);
    }
  }

  async enqueueSeriesRange(): Promise<void> {
    this.busy.set(true);
    try {
      const lo = Math.max(1, Math.min(this.startChapter, this.endChapter));
      const hi = Math.max(lo, this.endChapter);
      const batch: EnqueueChapterDownloadItem[] = [];
      for (let ch = lo; ch <= hi && batch.length < 25; ch++) {
        batch.push({
          seriesTitle: this.seriesTitle.trim() || 'Untitled Series',
          chapterNumber: ch,
          sourceUrl: `${this.targetUrl.replace(/\/+$/, '')}/chapter-${ch}`,
          captureMode: 'DomYRanker',
        });
      }
      await firstValueFrom(this.queueService.enqueueDownloads(batch));
      this.statusMessage.set(`${batch.length} bölüm sıraya eklendi.`);
      await this.refreshQueue();
    } finally {
      this.busy.set(false);
    }
  }

  async refreshQueue(): Promise<void> {
    try {
      this.queueItems.set(await firstValueFrom(this.queueService.getQueue(50)));
    } catch {
      // Ignore offline unit test check
    }
  }
}
