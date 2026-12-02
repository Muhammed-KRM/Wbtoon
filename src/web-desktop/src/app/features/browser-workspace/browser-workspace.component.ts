import { CommonModule } from '@angular/common';
import {
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { HubConnection, HubConnectionBuilder } from '@microsoft/signalr';
import { firstValueFrom } from 'rxjs';
import {
  BrowserImageCandidateDto,
  BrowserLinkCandidateDto,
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
            <button type="button" class="wb-icon-sq" (click)="reloadActive()" data-tip="Sayfayı Yenile">
              <i class="ri-refresh-line"></i>
            </button>
            <strong>{{ pageTitle() }}</strong>
            @if (liveEngineAvailable()) {
              <span class="wb-tag live">CANLI CHROMIUM</span>
            } @else {
              <span class="wb-tag">HTML ÖNİZLEME</span>
            }
          </div>
          <div class="nav-controls">
            <button
              type="button"
              class="wb-btn-primary"
              [disabled]="busy() || (!sessionId() && detectedImages().length === 0)"
              (click)="captureAndTranslateNow()"
            >
              <i class="ri-translate-2"></i>
              {{ busy() ? 'Çevriliyor...' : 'Bu Bölümü Yakala & Çevir' }}
            </button>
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
            <button type="button" class="wb-task-tab" [class.active]="viewTab() === 'page'" (click)="selectPageTab()">
              <i class="ri-window-line"></i>
              <span>01 // WEB SAYFASI GÖRÜNÜMÜ</span>
            </button>
            <button type="button" class="wb-task-tab" [class.active]="viewTab() === 'strips'" (click)="viewTab.set('strips')">
              <i class="ri-image-2-line"></i>
              <span>02 // GÖRSEL YAKALAYICI ({{ detectedImages().length }})</span>
            </button>
            <button type="button" class="wb-task-tab" [class.active]="viewTab() === 'tabshare'" (click)="viewTab.set('tabshare')">
              <i class="ri-tv-2-line"></i>
              <span>03 // AÇIK SEKMEYİ CANLI YANSIT</span>
            </button>
          </div>

          @if (viewTab() === 'page') {
            <div class="wb-browser-viewport">
              <div class="wb-cdp-bar">
                <div class="nav-controls">
                  <button
                    type="button"
                    class="wb-tag"
                    [class.accent]="renderMode() === 'cdp'"
                    (click)="switchRenderMode('cdp')"
                    style="cursor: pointer"
                  >
                    <i class="ri-chrome-line"></i> Canlı Tarayıcı (CDP)
                  </button>
                  <button
                    type="button"
                    class="wb-tag"
                    [class.accent]="renderMode() === 'proxy'"
                    (click)="switchRenderMode('proxy')"
                    style="cursor: pointer"
                  >
                    <i class="ri-code-view"></i> Hafif HTML
                  </button>
                  @if (renderMode() === 'cdp' && sessionId()) {
                    <button type="button" class="wb-btn-secondary" (click)="scrollLiveCanvas(-420)" [disabled]="busy()">
                      <i class="ri-arrow-up-s-line"></i> Yukarı
                    </button>
                    <button type="button" class="wb-btn-secondary" (click)="scrollLiveCanvas(420)" [disabled]="busy()">
                      <i class="ri-arrow-down-s-line"></i> Aşağı Kaydır
                    </button>
                  }
                </div>
                <div class="nav-controls">
                  @if (renderMode() === 'cdp' && sessionId()) {
                    <button type="button" class="wb-btn-secondary" (click)="refreshDomStrips()" [disabled]="busy()">
                      <i class="ri-image-add-line"></i> Şeritleri Tara ({{ detectedImages().length }})
                    </button>
                  }
                </div>
              </div>

              @if (detectedLinks().length) {
                <div class="wb-link-bar">
                  @for (lnk of detectedLinks().slice(0, 16); track lnk.url) {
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

              @if (renderMode() === 'cdp' && liveEngineAvailable()) {
                <div class="wb-cdp-stage">
                  <canvas
                    #liveBrowserCanvas
                    class="wb-cdp-canvas"
                    width="1280"
                    height="800"
                    tabindex="0"
                    aria-label="Etkileşimli Canlı Tarayıcı Penceresi"
                    (click)="onCanvasClick($event)"
                    (wheel)="onCanvasWheel($event)"
                    (keydown)="onCanvasKeydown($event)"
                  ></canvas>
                </div>
              } @else {
                <iframe
                  class="wb-browser-iframe"
                  sandbox="allow-scripts"
                  [srcdoc]="safeSrcDoc()"
                  title="Wbtoon Gömülü Tarayıcı Penceresi"
                ></iframe>
              }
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
                @if (renderMode() === 'cdp' && sessionId()) {
                  <button type="button" class="wb-btn-secondary" (click)="refreshDomStrips()" [disabled]="busy()">
                    <i class="ri-refresh-line"></i> Canlı Sayfadan Yeniden Tara
                  </button>
                }
              </div>
              <div class="wb-strip-preview-grid">
                @for (img of detectedImages(); track img.url) {
                  <button
                    type="button"
                    class="wb-strip-card"
                    [class.selected]="isSelected(img.url)"
                    (click)="toggleImage(img.url)"
                  >
                    <img [src]="apiClient.buildBrowserImageProxyUrl(img.url, finalUrl())" [alt]="img.alt ?? 'Sayfa'" loading="lazy" />
                    <small>#{{ img.index + 1 }} • {{ img.alt || 'Panel' }}</small>
                  </button>
                } @empty {
                  <p class="wb-sub">Bu sayfada henüz yakalanabilir görsel bulunmadı. Önce yukarıdan bir webtoon bölüm URL'sine git, sayfayı kaydırıp "Şeritleri Tara"ya bas veya Sekme 03 ile canlı yansıt.</p>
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
  @ViewChild('liveBrowserCanvas') liveCanvasRef?: ElementRef<HTMLCanvasElement>;

  targetUrl = 'https://www.google.com';
  seriesTitle = 'Return of the Crazy Demon';
  sourceLang = 'en';
  startChapter = 222;
  endChapter = 223;

  readonly showRangeAndAdvanced = signal(false);
  readonly viewTab = signal<'page' | 'strips' | 'tabshare'>('page');
  readonly renderMode = signal<'cdp' | 'proxy'>('cdp');
  readonly liveEngineAvailable = signal(true);
  readonly sessionId = signal<string | null>(null);
  readonly pageTitle = signal('Gömülü Tarayıcı');
  readonly finalUrl = signal('https://www.google.com');
  readonly busy = signal(false);
  readonly safetyAlert = signal<string | null>(null);
  readonly statusMessage = signal('Canlı tarayıcı hazırlanıyor...');
  readonly queueItems = signal<DownloadQueueItemDto[]>([]);
  readonly detectedImages = signal<BrowserImageCandidateDto[]>([]);
  readonly detectedLinks = signal<BrowserLinkCandidateDto[]>([]);
  readonly safeSrcDoc = signal<SafeHtml>('');
  readonly selectedImageUrls = signal<string[]>([]);
  readonly translatedResult = signal<TranslatePagesResponseDto | null>(null);
  readonly shareActive = signal(false);
  readonly capturedFiles = signal<File[]>([]);

  private navHistory: string[] = [];
  private navIdx = -1;
  private mediaStream: MediaStream | null = null;
  private hubConnection: HubConnection | null = null;
  private joinedHubSessionId: string | null = null;
  private lastFrameBase64: string | null = null;
  private wheelTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingWheelDeltaY = 0;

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
    if (this.wheelTimer) clearTimeout(this.wheelTimer);
    this.stopTabShare();
    void this.hubConnection?.stop();
    const sid = this.sessionId();
    if (sid) {
      this.apiClient.closeBrowserSession(sid).subscribe({ error: () => {} });
    }
  }

  canNavBack(): boolean { return this.navIdx > 0 || (this.renderMode() === 'cdp' && !!this.sessionId()); }
  canNavForward(): boolean { return this.navIdx < this.navHistory.length - 1 || (this.renderMode() === 'cdp' && !!this.sessionId()); }

  navBack(): void {
    if (this.renderMode() === 'cdp' && this.liveEngineAvailable() && this.sessionId()) {
      void this.dispatchCdpInput({ type: 'back' });
      return;
    }
    if (this.navIdx > 0) void this.navigate(this.navHistory[--this.navIdx], false);
  }

  navForward(): void {
    if (this.renderMode() === 'cdp' && this.liveEngineAvailable() && this.sessionId()) {
      void this.dispatchCdpInput({ type: 'forward' });
      return;
    }
    if (this.navIdx < this.navHistory.length - 1) void this.navigate(this.navHistory[++this.navIdx], false);
  }

  reloadActive(): void {
    if (this.renderMode() === 'cdp' && this.liveEngineAvailable() && this.sessionId()) {
      void this.dispatchCdpInput({ type: 'reload' });
      return;
    }
    void this.navigate(this.targetUrl, false);
  }

  setGoogleHome(): void {
    this.targetUrl = 'https://www.google.com';
    this.safetyAlert.set(null);
    void this.navigate(this.targetUrl);
  }

  selectPageTab(): void {
    this.viewTab.set('page');
    if (this.lastFrameBase64) {
      setTimeout(() => this.paintCanvasFrame(this.lastFrameBase64!), 0);
    }
  }

  switchRenderMode(mode: 'cdp' | 'proxy'): void {
    this.renderMode.set(mode);
    void this.navigate(this.targetUrl, false);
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
      if (this.renderMode() === 'cdp') {
        const res = await firstValueFrom(
          this.apiClient.openBrowserSession({
            urlOrQuery: q,
            viewportWidth: 1280,
            viewportHeight: 800,
            sessionId: this.sessionId(),
          })
        );

        this.liveEngineAvailable.set(res.liveEngineAvailable);
        if (res.liveEngineAvailable) {
          this.sessionId.set(res.sessionId);
          this.applySessionState(res, pushHistory);
          void this.ensureHubConnected(res.sessionId);
          return;
        }
        // Binary missing fallback -> continue seamlessly via proxy inspect
        this.renderMode.set('proxy');
      }

      const proxyRes = await firstValueFrom(this.apiClient.inspectBrowserUrl(q));
      this.pageTitle.set(proxyRes.title);
      this.finalUrl.set(proxyRes.finalUrl || q);
      this.targetUrl = proxyRes.finalUrl || q;
      this.safeSrcDoc.set(this.sanitizer.bypassSecurityTrustHtml(proxyRes.sanitizedHtml));
      this.detectedImages.set(proxyRes.images);
      this.detectedLinks.set(proxyRes.links);
      this.selectedImageUrls.set(proxyRes.images.map((i) => i.url));
      if (pushHistory) {
        this.navHistory = [...this.navHistory.slice(0, this.navIdx + 1), this.targetUrl];
        this.navIdx = this.navHistory.length - 1;
      }
      if (proxyRes.safetyBlocked) {
        this.reportSafetyBlocked(proxyRes.safetyReason ?? 'Doğrulama kapısı algılandı.');
      } else {
        this.statusMessage.set(`${proxyRes.title} (${proxyRes.images.length} görsel, ${proxyRes.links.length} bağlantı)`);
      }
    } catch {
      this.statusMessage.set('Sayfa tarayıcı köprüsünden açılamadı; URL veya "Açık Sekmeyi Canlı Yansıt" modunu dene.');
    } finally {
      this.busy.set(false);
    }
  }

  onCanvasClick(ev: MouseEvent): void {
    const canvas = this.liveCanvasRef?.nativeElement;
    if (!canvas || !this.sessionId()) return;
    canvas.focus();
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.round(((ev.clientX - rect.left) / rect.width) * 1280);
    const y = Math.round(((ev.clientY - rect.top) / rect.height) * 800);
    void this.dispatchCdpInput({ type: 'click', x, y });
  }

  onCanvasWheel(ev: WheelEvent): void {
    if (!this.sessionId()) return;
    ev.preventDefault();
    this.pendingWheelDeltaY += ev.deltaY;
    if (this.wheelTimer) return;
    this.wheelTimer = setTimeout(() => {
      const dy = Math.round(this.pendingWheelDeltaY);
      this.pendingWheelDeltaY = 0;
      this.wheelTimer = null;
      void this.dispatchCdpInput({ type: 'wheel', x: 640, y: 400, deltaY: dy });
    }, 120);
  }

  onCanvasKeydown(ev: KeyboardEvent): void {
    if (!this.sessionId()) return;
    if (['Enter', 'Backspace', 'Tab', 'Escape', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(ev.key)) {
      ev.preventDefault();
      void this.dispatchCdpInput({ type: 'key', key: ev.key });
    } else if (ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      ev.preventDefault();
      void this.dispatchCdpInput({ type: 'key', text: ev.key });
    }
  }

  scrollLiveCanvas(deltaY: number): void {
    void this.dispatchCdpInput({ type: 'wheel', x: 640, y: 400, deltaY });
  }

  async refreshDomStrips(): Promise<void> {
    const sid = this.sessionId();
    if (!sid || this.busy()) return;
    this.busy.set(true);
    try {
      const state = await firstValueFrom(this.apiClient.captureBrowserSessionStrips(sid));
      this.applySessionState(state, false);
    } finally {
      this.busy.set(false);
    }
  }

  async captureAndTranslateNow(): Promise<void> {
    if (this.renderMode() === 'cdp' && this.liveEngineAvailable() && this.sessionId()) {
      await this.translateCdpSessionStrips();
      return;
    }
    await this.translateSelectedImages();
  }

  async translateCdpSessionStrips(): Promise<void> {
    const sid = this.sessionId();
    if (!sid || this.busy()) return;
    this.busy.set(true);
    try {
      const selected = this.selectedImageUrls();
      const res = await firstValueFrom(
        this.apiClient.translateBrowserSessionStrips(sid, {
          seriesTitle: this.seriesTitle || this.pageTitle(),
          chapterNumber: this.startChapter,
          sourceLang: this.sourceLang,
          targetLang: 'tr',
          profile: 'StudioQuality',
          selectedImageUrls: selected.length > 0 ? selected : undefined,
        })
      );
      this.translatedResult.set(res);
    } catch (err: unknown) {
      this.statusMessage.set(err instanceof Error ? err.message : 'Canlı oturumdan görseller çevrilemedi.');
    } finally {
      this.busy.set(false);
    }
  }

  private async dispatchCdpInput(input: {
    type: 'click' | 'wheel' | 'key' | 'back' | 'forward' | 'reload';
    x?: number;
    y?: number;
    deltaY?: number;
    key?: string;
    text?: string;
  }): Promise<void> {
    const sid = this.sessionId();
    if (!sid) return;
    try {
      const state = await firstValueFrom(this.apiClient.sendBrowserSessionInput(sid, input));
      this.applySessionState(state, false);
    } catch {
      // Non-fatal transient frame error
    }
  }

  private applySessionState(state: {
    currentUrl: string;
    title: string;
    safetyBlocked: boolean;
    safetyReason: string | null;
    frameBase64Jpeg: string | null;
    images: BrowserImageCandidateDto[];
    links: BrowserLinkCandidateDto[];
  }, pushHistory: boolean): void {
    this.pageTitle.set(state.title || 'Wbtoon Canlı Tarayıcı');
    if (state.currentUrl && state.currentUrl !== 'about:blank') {
      this.finalUrl.set(state.currentUrl);
      this.targetUrl = state.currentUrl;
      if (pushHistory) {
        this.navHistory = [...this.navHistory.slice(0, this.navIdx + 1), state.currentUrl];
        this.navIdx = this.navHistory.length - 1;
      }
    }
    this.detectedImages.set(state.images);
    this.detectedLinks.set(state.links);
    if (state.images.length > 0) {
      this.selectedImageUrls.set(state.images.map((i) => i.url));
    }
    if (state.safetyBlocked) {
      this.reportSafetyBlocked(state.safetyReason ?? 'Doğrulama kapısı algılandı.');
    } else {
      this.safetyAlert.set(null);
      this.statusMessage.set(`${state.title} (${state.images.length} yakalanabilir panel, ${state.links.length} bağlantı)`);
    }
    if (state.frameBase64Jpeg) {
      this.lastFrameBase64 = state.frameBase64Jpeg;
      setTimeout(() => this.paintCanvasFrame(state.frameBase64Jpeg!), 0);
    }
  }

  private async ensureHubConnected(sessionId: string): Promise<void> {
    if (typeof window === 'undefined' || typeof Image === 'undefined') return;
    try {
      if (!this.hubConnection) {
        this.hubConnection = new HubConnectionBuilder()
          .withUrl(`${this.apiClient.apiOrigin()}/hubs/browser-session`)
          .withAutomaticReconnect()
          .build();

        this.hubConnection.on('BrowserFrameUpdated', (msg: {
          sessionId?: string;
          base64Jpeg?: string;
          currentUrl?: string;
          title?: string;
          safetyBlocked?: boolean;
          safetyReason?: string | null;
        }) => {
          if (msg.sessionId !== this.sessionId() || !msg.base64Jpeg) return;
          this.lastFrameBase64 = msg.base64Jpeg;
          if (msg.currentUrl && msg.currentUrl !== 'about:blank') {
            this.finalUrl.set(msg.currentUrl);
            this.targetUrl = msg.currentUrl;
          }
          if (msg.title) this.pageTitle.set(msg.title);
          if (msg.safetyBlocked) {
            this.reportSafetyBlocked(msg.safetyReason ?? 'Doğrulama kapısı algılandı.');
          }
          this.paintCanvasFrame(msg.base64Jpeg);
        });
        await this.hubConnection.start();
      }
      if (this.joinedHubSessionId !== sessionId) {
        this.joinedHubSessionId = sessionId;
        await this.hubConnection.invoke('JoinSession', sessionId);
      }
    } catch {
      // REST captureScreenshot still delivers immediate frames even if SignalR fails
    }
  }

  private paintCanvasFrame(base64Jpeg: string): void {
    const canvas = this.liveCanvasRef?.nativeElement;
    if (!canvas || typeof Image === 'undefined') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    };
    img.src = `data:image/jpeg;base64,${base64Jpeg}`;
  }

  isSelected(url: string): boolean { return this.selectedImageUrls().includes(url); }

  toggleImage(url: string): void {
    this.selectedImageUrls.update((curr) => (curr.includes(url) ? curr.filter((u) => u !== url) : [...curr, url]));
  }

  selectAllImages(): void {
    const all = this.detectedImages().map((i) => i.url);
    this.selectedImageUrls.set(this.selectedImageUrls().length === all.length ? [] : all);
  }

  async translateSelectedImages(): Promise<void> {
    if (this.renderMode() === 'cdp' && this.liveEngineAvailable() && this.sessionId()) {
      await this.translateCdpSessionStrips();
      return;
    }
    const urls = this.selectedImageUrls();
    if (urls.length === 0 || this.busy()) return;
    this.busy.set(true);
    try {
      const res = await firstValueFrom(
        this.apiClient.translateRemoteImages({
          pageUrl: this.finalUrl() || this.targetUrl,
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
