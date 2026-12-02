import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { ActivatedRoute, NavigationEnd, Router, RouterLink } from '@angular/router';
import { HubConnection, HubConnectionBuilder } from '@microsoft/signalr';
import { Subscription, filter, firstValueFrom } from 'rxjs';
import {
  BrowserImageCandidateDto,
  BrowserLinkCandidateDto,
  DownloadQueueItemDto,
  EnqueueChapterDownloadItem,
  TranslatePagesResponseDto,
} from '../../core/models/wbtoon.models';
import { ApiClientService } from '../../core/services/api-client.service';
import { DesktopBridgeService, TauriCaptureBridgePayload } from '../../core/services/desktop-bridge.service';
import { GlossaryQueueService } from '../../core/services/glossary-queue.service';
import { SignalrService } from '../../core/services/signalr.service';
import { WebtoonViewerComponent } from '../reader/webtoon-viewer.component';

interface ClassifiedBrowserImage extends BrowserImageCandidateDto {
  isComicPage: boolean;
  classificationReason: string;
}

@Component({
  selector: 'app-browser-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, WebtoonViewerComponent],
  template: `
    <div class="wb-dock-stack">
      @if (translatedResult(); as trRes) {
        <div class="wb-pane-header">
          <div class="nav-controls">
            <button type="button" class="wb-btn-secondary" (click)="returnFromTranslatedReader()">
              <i class="ri-arrow-left-line"></i> Tarayıcıya Kaldığın Yerden Dön
            </button>
            @if (busy() && streamingTotalPages() > trRes.pages.length) {
              <span class="wb-tag accent">
                <i class="ri-loader-4-line"></i> CANLI AKIŞ • {{ trRes.pages.length }} / {{ streamingTotalPages() }} sayfa hazır (aşağı kaydırarak oku, kalanlar ekleniyor…)
              </span>
            } @else {
              <span class="wb-tag live">ÇEVİRİ TAMAMLANDI • AŞAĞI KAYDIRARAK OKU</span>
              <span class="wb-tag">{{ trRes.pages.length }} sayfa çevrildi</span>
            }
          </div>
          <div class="nav-controls">
            <a [routerLink]="['/reader', trRes.chapterId]" class="wb-btn-primary">
              <i class="ri-book-open-line"></i> Tam Okuyucuda Aç →
            </a>
            <a routerLink="/library" class="wb-btn-secondary">Kütüphane</a>
          </div>
        </div>
        @if (translateError()) {
          <div class="wb-banner error" role="alert" style="margin-bottom: 0.6rem">
            <i class="ri-error-warning-line"></i>
            <strong> Kısmi Akış Uyarısı:</strong> {{ translateError() }}
          </div>
        }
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
            @if (isNativeDesktop()) {
              <span class="wb-tag live">NATIVE WEBVIEW2</span>
            } @else if (liveEngineAvailable()) {
              <span class="wb-tag live">CANLI CHROMIUM</span>
            } @else {
              <span class="wb-tag">HTML ÖNİZLEME</span>
            }
          </div>
          <div class="nav-controls">
            <button
              type="button"
              class="wb-btn-primary"
              [disabled]="busy() || (!isNativeDesktop() && !sessionId() && detectedImages().length === 0)"
              (click)="captureAndTranslateNow()"
            >
              <i class="ri-translate-2"></i>
              {{ busy() ? 'Çevriliyor...' : 'Bu Bölümü Yakala & Çevir' }}
            </button>
            <button type="button" class="wb-btn-secondary" (click)="toggleRangePanel()">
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
              placeholder="Webtoon adresi (ör. https://asurascans.com/browse/comics) veya aranacak seri..."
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

          @if (translatingProgress()) {
            <div class="wb-banner" role="status" style="margin-bottom: 0.7rem; border-color: var(--wb-accent-10); display: block;">
              <div>
                <i class="ri-loader-4-line"></i>
                <strong> Çeviri İşleniyor ({{ jobTotalPages() }} sayfa):</strong> {{ translatingProgress() }}
              </div>
              <div class="wb-progress-track" aria-label="Çeviri ilerlemesi">
                <div class="wb-progress-fill" [style.width.%]="jobPercent()"></div>
              </div>
              <small class="wb-progress-meta">
                <b>%{{ jobPercent() }}</b> • Aşama: <b>{{ jobStageLabel() }}</b> • Geçen: <b>{{ elapsedLabel() }}</b> •
                Tahmini kalan: <b>{{ etaLabel() }}</b>
                @if (jobEvent()?.message) { • {{ jobEvent()?.message }} }
              </small>
            </div>
          }

          @if (translateError()) {
            <div class="wb-banner error" role="alert" style="margin-bottom: 0.7rem">
              <i class="ri-error-warning-line"></i>
              <strong> Çeviri Hatası:</strong> {{ translateError() }}
              <button type="button" class="wb-btn-secondary" style="margin-left: 0.6rem" (click)="translateError.set(null)">
                Kapat
              </button>
            </div>
          }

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
              <button type="button" class="wb-btn-secondary" style="margin-left: 0.6rem" (click)="switchViewportTab('tabshare')">
                <i class="ri-tv-2-line"></i> Açık Sekmeyi Yansıt Moduna Geç →
              </button>
            </div>
          }

          <!-- 3 VIEWPORT MODES -->
          <div class="wb-task-tabs" role="tablist">
            <button type="button" class="wb-task-tab" [class.active]="viewTab() === 'page'" (click)="switchViewportTab('page')">
              <i class="ri-window-line"></i>
              <span>01 // WEB SAYFASI GÖRÜNÜMÜ</span>
            </button>
            <button type="button" class="wb-task-tab" [class.active]="viewTab() === 'strips'" (click)="switchViewportTab('strips')">
              <i class="ri-image-2-line"></i>
              <span>02 // GÖRSEL YAKALAYICI ({{ comicPageCount() }} sayfa / {{ detectedImages().length }} toplam)</span>
            </button>
            <button type="button" class="wb-task-tab" [class.active]="viewTab() === 'tabshare'" (click)="switchViewportTab('tabshare')">
              <i class="ri-tv-2-line"></i>
              <span>03 // AÇIK SEKMEYİ CANLI YANSIT</span>
            </button>
          </div>

          @if (viewTab() === 'page') {
            <div class="wb-browser-viewport">
              <div class="wb-cdp-bar">
                <div class="nav-controls">
                  @if (isNativeDesktop()) {
                    <button
                      type="button"
                      class="wb-tag"
                      [class.accent]="renderMode() === 'webview2'"
                      (click)="switchRenderMode('webview2')"
                      style="cursor: pointer"
                    >
                      <i class="ri-computer-line"></i> Native Edge WebView2
                    </button>
                  }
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
                  @if (!isNativeDesktop()) {
                    <button type="button" class="wb-btn-secondary" (click)="launchNativeDesktopWindow()" [disabled]="busy()">
                      <i class="ri-computer-line"></i> Masaüstü Native WebView2 Penceresinde Aç
                    </button>
                  }
                  @if (renderMode() === 'webview2' && isNativeDesktop()) {
                    <button type="button" class="wb-btn-secondary" (click)="captureFromNativeWebView(false, true)" [disabled]="busy()">
                      <i class="ri-image-add-line"></i> WebView2 Şeritlerini Tara ({{ comicPageCount() }})
                    </button>
                  } @else if (renderMode() === 'cdp' && sessionId()) {
                    <button type="button" class="wb-btn-secondary" (click)="refreshDomStrips()" [disabled]="busy()">
                      <i class="ri-image-add-line"></i> Şeritleri Tara ({{ comicPageCount() }})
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

              @if (renderMode() === 'webview2' && isNativeDesktop()) {
                <div #nativeWebviewHost class="wb-native-webview-host">
                  <span>Native Edge WebView2 penceresi bu alana yerleştiriliyor... ({{ targetUrl }})</span>
                </div>
              } @else if (renderMode() === 'cdp' && liveEngineAvailable()) {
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
              <div class="nav-controls" style="margin-bottom: 0.65rem">
                <button
                  type="button"
                  class="wb-btn-primary"
                  [disabled]="busy() || selectedImageUrls().length === 0"
                  (click)="translateSelectedImages()"
                >
                  <i class="ri-translate-2"></i>
                  {{ busy() ? 'İndirilip Çevriliyor...' : 'Seçili Sayfaları Türkçeye Çevir & Oku (' + selectedImageUrls().length + ')' }}
                </button>
                <button type="button" class="wb-btn-secondary" (click)="selectOnlyComicPages()">
                  <i class="ri-magic-line"></i> Sadece Sayfaları Seç ({{ comicPageCount() }})
                </button>
                <button type="button" class="wb-btn-secondary" (click)="selectAllImages()">Tümünü Seç / Kaldır</button>
                @if (otherImageCount() > 0) {
                  <button type="button" class="wb-btn-secondary" (click)="showNonComicImages.set(!showNonComicImages())">
                    <i class="ri-filter-3-line"></i>
                    {{ showNonComicImages() ? 'Kapak/Reklamları Gizle' : 'Diğer Görselleri Göster (' + otherImageCount() + ')' }}
                  </button>
                }
                @if (renderMode() === 'webview2' && isNativeDesktop()) {
                  <button type="button" class="wb-btn-secondary" (click)="captureFromNativeWebView(false, false)" [disabled]="busy()">
                    <i class="ri-refresh-line"></i> WebView2'den Yeniden Tara
                  </button>
                } @else if (renderMode() === 'cdp' && sessionId()) {
                  <button type="button" class="wb-btn-secondary" (click)="refreshDomStrips()" [disabled]="busy()">
                    <i class="ri-refresh-line"></i> Canlı Sayfadan Yeniden Tara
                  </button>
                }
              </div>
              <div class="wb-strip-preview-grid">
                @for (img of visibleStripImages(); track img.url) {
                  <button
                    type="button"
                    class="wb-strip-card"
                    [class.selected]="isSelected(img.url)"
                    (click)="toggleImage(img.url)"
                  >
                    <img [src]="apiClient.buildBrowserImageProxyUrl(img.url, finalUrl())" [alt]="img.alt ?? 'Sayfa'" loading="lazy" />
                    <small>
                      <span class="wb-tag" [class.live]="img.isComicPage" style="padding: 1px 5px; font-size: 0.65rem">
                        {{ img.isComicPage ? 'SAYFA' : 'DİĞER' }}
                      </span>
                      #{{ img.index + 1 }} • {{ img.classificationReason }}
                    </small>
                  </button>
                } @empty {
                  <p class="wb-sub">Bu sayfada henüz yakalanabilir çizgi roman sayfası bulunmadı. Önce Sekme 01'den bir bölüm sayfası açıp "WebView2 Şeritlerini Tara"ya bas veya Sekme 03 ile canlı yansıt.</p>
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
  readonly desktopBridge = inject(DesktopBridgeService);
  private readonly queueService = inject(GlossaryQueueService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  @ViewChild('shareVideo') shareVideoRef?: ElementRef<HTMLVideoElement>;
  @ViewChild('liveBrowserCanvas') liveCanvasRef?: ElementRef<HTMLCanvasElement>;
  @ViewChild('nativeWebviewHost') nativeHostRef?: ElementRef<HTMLDivElement>;

  targetUrl = 'https://www.google.com';
  seriesTitle = 'Return of the Crazy Demon';
  sourceLang = 'en';
  startChapter = 222;
  endChapter = 223;

  readonly isNativeDesktop = signal(this.desktopBridge.isTauriDesktop());
  readonly showRangeAndAdvanced = signal(false);
  readonly showNonComicImages = signal(false);
  readonly viewTab = signal<'page' | 'strips' | 'tabshare'>('page');
  readonly renderMode = signal<'webview2' | 'cdp' | 'proxy'>(
    this.desktopBridge.isTauriDesktop() ? 'webview2' : 'cdp'
  );
  readonly liveEngineAvailable = signal(true);
  readonly sessionId = signal<string | null>(null);
  readonly pageTitle = signal('Gömülü Tarayıcı');
  readonly finalUrl = signal('https://www.google.com');
  readonly busy = signal(false);
  readonly safetyAlert = signal<string | null>(null);
  readonly translateError = signal<string | null>(null);
  readonly translatingProgress = signal<string | null>(null);
  readonly statusMessage = signal('Tarayıcı hazırlanıyor...');
  readonly queueItems = signal<DownloadQueueItemDto[]>([]);
  readonly detectedImages = signal<ClassifiedBrowserImage[]>([]);
  readonly detectedLinks = signal<BrowserLinkCandidateDto[]>([]);
  readonly safeSrcDoc = signal<SafeHtml>('');
  readonly selectedImageUrls = signal<string[]>([]);
  readonly translatedResult = signal<TranslatePagesResponseDto | null>(null);
  readonly shareActive = signal(false);
  readonly capturedFiles = signal<File[]>([]);

  private readonly signalr = inject(SignalrService);
  readonly activeJobId = signal<string | null>(null);
  readonly jobTotalPages = signal(0);
  readonly streamingTotalPages = signal(0);
  private streamRunCounter = 0;
  private readonly jobStartedAtMs = signal(0);
  private readonly nowTickMs = signal(Date.now());
  private readonly estimatedTotalSec = signal(0);
  private lastCalibratedPercent = 0;
  private jobTimer: ReturnType<typeof setInterval> | null = null;

  readonly jobEvent = computed(() => {
    const e = this.signalr.latestProgress();
    const id = this.activeJobId();
    return e && id && e.jobId.toLowerCase() === id.toLowerCase() ? e : null;
  });
  readonly jobPercent = computed(() => Math.max(0, Math.min(100, Math.round(this.jobEvent()?.percent ?? 0))));
  readonly jobStageLabel = computed(() => {
    const stage = this.jobEvent()?.stage ?? '';
    if (/detect|ocr/i.test(stage)) return 'Balon algılama + OCR';
    if (/translat/i.test(stage)) return 'Türkçe çeviri (LLM)';
    if (/inpaint/i.test(stage)) return 'Eski yazıları temizleme';
    if (/typeset|render/i.test(stage)) return 'Türkçe yazı yerleştirme';
    if (/split|persist|complet|cache/i.test(stage)) return 'Kaydediliyor / Tamamlandı';
    return stage || 'Başlatılıyor…';
  });
  readonly elapsedSeconds = computed(() =>
    Math.max(0, Math.round((this.nowTickMs() - this.jobStartedAtMs()) / 1000))
  );
  readonly elapsedLabel = computed(() => this.formatDuration(this.elapsedSeconds()));
  readonly etaLabel = computed(() => {
    const p = this.jobPercent();
    if (p >= 100) return 'bitti';
    const el = this.elapsedSeconds();
    const total = this.estimatedTotalSec();
    if (total <= 0) return 'hesaplanıyor…';
    const remaining = total - el;
    if (remaining <= 5) return 'neredeyse bitti…';
    return `~${this.formatDuration(remaining)}`;
  });

  readonly comicPageCount = computed(() => this.detectedImages().filter((i) => i.isComicPage).length);
  readonly otherImageCount = computed(() => this.detectedImages().filter((i) => !i.isComicPage).length);
  readonly visibleStripImages = computed(() => {
    const all = this.detectedImages();
    if (this.showNonComicImages()) return all;
    const onlyPages = all.filter((i) => i.isComicPage);
    return onlyPages.length > 0 ? onlyPages : all;
  });

  private navHistory: string[] = [];
  private navIdx = -1;
  private mediaStream: MediaStream | null = null;
  private hubConnection: HubConnection | null = null;
  private joinedHubSessionId: string | null = null;
  private lastFrameBase64: string | null = null;
  private wheelTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingWheelDeltaY = 0;
  private hostResizeObserver: ResizeObserver | null = null;
  private unlistenNavigated: (() => void) | null = null;
  private unlistenCaptured: (() => void) | null = null;
  private routerSub: Subscription | null = null;
  private isRouteActive = true;

  private readonly windowGeometryListener = () => {
    void this.syncNativeWebViewBounds();
  };

  private readonly messageListener = (ev: MessageEvent) => {
    const data = ev.data as { type?: string; url?: string } | null;
    if (data?.type === 'wbtoon-nav' && data.url) {
      void this.navigate(data.url);
    }
  };

  ngOnInit(): void {
    if (typeof window !== 'undefined') {
      window.addEventListener('message', this.messageListener);
      window.addEventListener('resize', this.windowGeometryListener);
      window.addEventListener('scroll', this.windowGeometryListener, true);
    }

    // Hide (do NOT close!) native WebView2 when switching to another sidebar tab, and restore when returning
    this.routerSub = this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe((ev) => {
        const active = ev.urlAfterRedirects.startsWith('/browser');
        this.isRouteActive = active;
        if (this.isNativeDesktop() && this.renderMode() === 'webview2') {
          const shouldShow = active && this.viewTab() === 'page' && !this.translatedResult();
          void this.desktopBridge.setVisibility(shouldShow);
          if (shouldShow) {
            setTimeout(() => void this.syncNativeWebViewBounds(), 40);
          }
        }
        if (active && this.lastFrameBase64 && this.viewTab() === 'page') {
          setTimeout(() => this.paintCanvasFrame(this.lastFrameBase64!), 0);
        }
      });

    if (this.isNativeDesktop()) {
      void this.desktopBridge
        .listen<string>('wb-webview-navigated', (u) => {
          if (u) {
            this.targetUrl = u;
            this.finalUrl.set(u);
          }
        })
        .then((fn) => { this.unlistenNavigated = fn; });
      void this.desktopBridge
        .listen<TauriCaptureBridgePayload>('wb-webview-captured', (p) => this.applyTauriCapturePayload(p))
        .then((fn) => { this.unlistenCaptured = fn; });
    }
    void this.refreshQueue();
    const initialUrl = this.route.snapshot.queryParamMap.get('url');
    if (initialUrl?.trim()) this.targetUrl = initialUrl.trim();
    void this.navigate(this.targetUrl);
  }

  ngOnDestroy(): void {
    this.routerSub?.unsubscribe();
    if (typeof window !== 'undefined') {
      window.removeEventListener('message', this.messageListener);
      window.removeEventListener('resize', this.windowGeometryListener);
      window.removeEventListener('scroll', this.windowGeometryListener, true);
    }
    this.hostResizeObserver?.disconnect();
    this.unlistenNavigated?.();
    this.unlistenCaptured?.();
    if (this.wheelTimer) clearTimeout(this.wheelTimer);
    if (this.jobTimer) clearInterval(this.jobTimer);
    this.stopTabShare();
    void this.hubConnection?.stop();
    const sid = this.sessionId();
    if (sid) {
      this.apiClient.closeBrowserSession(sid).subscribe({ error: () => {} });
    }
    if (this.isNativeDesktop()) {
      void this.desktopBridge.closeEmbeddedWebview();
    }
  }

  canNavBack(): boolean { return this.navIdx > 0 || this.renderMode() === 'webview2' || (this.renderMode() === 'cdp' && !!this.sessionId()); }
  canNavForward(): boolean { return this.navIdx < this.navHistory.length - 1 || this.renderMode() === 'webview2' || (this.renderMode() === 'cdp' && !!this.sessionId()); }

  navBack(): void {
    if (this.renderMode() === 'webview2' && this.isNativeDesktop()) {
      void this.desktopBridge.historyAction('back');
      return;
    }
    if (this.renderMode() === 'cdp' && this.liveEngineAvailable() && this.sessionId()) {
      void this.dispatchCdpInput({ type: 'back' });
      return;
    }
    if (this.navIdx > 0) void this.navigate(this.navHistory[--this.navIdx], false);
  }

  navForward(): void {
    if (this.renderMode() === 'webview2' && this.isNativeDesktop()) {
      void this.desktopBridge.historyAction('forward');
      return;
    }
    if (this.renderMode() === 'cdp' && this.liveEngineAvailable() && this.sessionId()) {
      void this.dispatchCdpInput({ type: 'forward' });
      return;
    }
    if (this.navIdx < this.navHistory.length - 1) void this.navigate(this.navHistory[++this.navIdx], false);
  }

  reloadActive(): void {
    if (this.renderMode() === 'webview2' && this.isNativeDesktop()) {
      void this.desktopBridge.historyAction('reload');
      return;
    }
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

  toggleRangePanel(): void {
    this.showRangeAndAdvanced.set(!this.showRangeAndAdvanced());
    setTimeout(() => void this.syncNativeWebViewBounds(), 30);
  }

  switchViewportTab(tab: 'page' | 'strips' | 'tabshare'): void {
    this.viewTab.set(tab);
    if (this.isNativeDesktop() && this.renderMode() === 'webview2') {
      void this.desktopBridge.setVisibility(tab === 'page' && !this.translatedResult() && this.isRouteActive);
      if (tab === 'page') {
        setTimeout(() => void this.syncNativeWebViewBounds(), 30);
      }
    }
    if (tab === 'page' && this.lastFrameBase64) {
      setTimeout(() => this.paintCanvasFrame(this.lastFrameBase64!), 0);
    }
  }

  returnFromTranslatedReader(): void {
    this.streamRunCounter++;
    this.streamingTotalPages.set(0);
    this.translatedResult.set(null);
    if (this.isNativeDesktop() && this.renderMode() === 'webview2' && this.viewTab() === 'page' && this.isRouteActive) {
      void this.desktopBridge.setVisibility(true);
      setTimeout(() => void this.syncNativeWebViewBounds(), 30);
    }
  }

  switchRenderMode(mode: 'webview2' | 'cdp' | 'proxy'): void {
    const prev = this.renderMode();
    this.renderMode.set(mode);
    if (prev === 'webview2' && mode !== 'webview2' && this.isNativeDesktop()) {
      void this.desktopBridge.setVisibility(false);
    }
    void this.navigate(this.targetUrl, false);
  }

  reportSafetyBlocked(reasonDetail: string): void {
    this.safetyAlert.set(reasonDetail);
    this.statusMessage.set('Otomasyon güvenlik kapısı nedeniyle durduruldu.');
  }

  async launchNativeDesktopWindow(): Promise<void> {
    this.busy.set(true);
    try {
      const res = await firstValueFrom(this.apiClient.launchNativeDesktopWindow(this.targetUrl));
      this.statusMessage.set(
        res.launched
          ? `${res.executable} (Native Edge WebView2) açıldı! Doğrulama veya giriş yaptıktan sonra üstten bölümü yakalayabilirsin.`
          : res.error || 'Masaüstü WebView2 penceresi açılamadı.'
      );
    } catch (err: unknown) {
      this.statusMessage.set(this.extractReadableError(err, 'Masaüstü WebView2 penceresi başlatılamadı.'));
    } finally {
      this.busy.set(false);
    }
  }

  async navigate(urlOrQuery: string, pushHistory = true): Promise<void> {
    const q = (urlOrQuery || 'https://www.google.com').trim();
    this.targetUrl = q;
    this.safetyAlert.set(null);
    this.translateError.set(null);
    this.busy.set(true);
    try {
      if (this.renderMode() === 'webview2' && this.isNativeDesktop()) {
        await new Promise((r) => setTimeout(r, 30));
        await this.openOrNavigateNativeWebView(q, pushHistory);
        return;
      }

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
        this.renderMode.set('proxy');
      }

      const proxyRes = await firstValueFrom(this.apiClient.inspectBrowserUrl(q));
      this.pageTitle.set(proxyRes.title);
      this.finalUrl.set(proxyRes.finalUrl || q);
      this.targetUrl = proxyRes.finalUrl || q;
      this.safeSrcDoc.set(this.sanitizer.bypassSecurityTrustHtml(proxyRes.sanitizedHtml));
      this.applyHeuristicClassification(proxyRes.images);
      this.detectedLinks.set(proxyRes.links);
      if (pushHistory) {
        this.navHistory = [...this.navHistory.slice(0, this.navIdx + 1), this.targetUrl];
        this.navIdx = this.navHistory.length - 1;
      }
      if (proxyRes.safetyBlocked) {
        this.reportSafetyBlocked(proxyRes.safetyReason ?? 'Doğrulama kapısı algılandı.');
      } else {
        this.statusMessage.set(`${proxyRes.title} (${this.comicPageCount()} sayfa, ${proxyRes.links.length} bağlantı)`);
      }
    } catch (err: unknown) {
      const msg = this.extractReadableError(err, 'Sayfa tarayıcı köprüsünden açılamadı.');
      this.statusMessage.set(
        this.renderMode() === 'webview2'
          ? `Native WebView2 hatası: ${msg}`
          : 'Sayfa tarayıcı köprüsünden açılamadı; URL veya "Açık Sekmeyi Canlı Yansıt" modunu dene.'
      );
    } finally {
      this.busy.set(false);
    }
  }

  private async openOrNavigateNativeWebView(url: string, pushHistory: boolean): Promise<void> {
    const hostEl = this.nativeHostRef?.nativeElement;
    const rect = hostEl?.getBoundingClientRect() ?? new DOMRect(80, 260, 1080, 620);
    const validated = await this.desktopBridge.openEmbeddedWebview(
      url,
      Math.max(0, Math.round(rect.left)),
      Math.max(0, Math.round(rect.top)),
      Math.max(200, Math.round(rect.width)),
      Math.max(200, Math.round(rect.height))
    );
    this.targetUrl = validated;
    this.finalUrl.set(validated);
    this.pageTitle.set(validated);
    if (pushHistory) {
      this.navHistory = [...this.navHistory.slice(0, this.navIdx + 1), validated];
      this.navIdx = this.navHistory.length - 1;
    }
    this.statusMessage.set(`Native Edge WebView2 açık: ${validated}`);
    this.attachHostResizeObserver();
  }

  private attachHostResizeObserver(): void {
    const hostEl = this.nativeHostRef?.nativeElement;
    if (!hostEl || typeof ResizeObserver === 'undefined') return;
    this.hostResizeObserver?.disconnect();
    this.hostResizeObserver = new ResizeObserver(() => {
      void this.syncNativeWebViewBounds();
    });
    this.hostResizeObserver.observe(hostEl);
  }

  private async syncNativeWebViewBounds(): Promise<void> {
    if (
      !this.isNativeDesktop() ||
      !this.isRouteActive ||
      this.renderMode() !== 'webview2' ||
      this.viewTab() !== 'page' ||
      this.translatedResult()
    ) {
      return;
    }
    const hostEl = this.nativeHostRef?.nativeElement;
    if (!hostEl) return;
    const rect = hostEl.getBoundingClientRect();
    if (rect.width < 120 || rect.height < 120) return;
    await this.desktopBridge.updateBounds(
      Math.max(0, Math.round(rect.left)),
      Math.max(0, Math.round(rect.top)),
      Math.round(rect.width),
      Math.round(rect.height)
    );
  }

  async captureFromNativeWebView(translateAfter: boolean, switchToStripsTab = false): Promise<void> {
    if (!this.isNativeDesktop()) return;
    this.translateError.set(null);
    this.busy.set(true);
    try {
      const payload = await this.desktopBridge.captureEmbeddedWebview();
      this.applyTauriCapturePayload(payload);
      if (switchToStripsTab && !payload.safety.blocked) {
        this.switchViewportTab('strips');
      }
      if (translateAfter && !payload.safety.blocked && this.selectedImageUrls().length > 0) {
        this.busy.set(false);
        await this.translateSelectedImages();
      }
    } catch (err: unknown) {
      const msg = this.extractReadableError(err, 'WebView2 yakalaması başarısız oldu.');
      this.translateError.set(msg);
      this.statusMessage.set(msg);
    } finally {
      this.busy.set(false);
    }
  }

  private applyTauriCapturePayload(payload: TauriCaptureBridgePayload): void {
    if (payload.pageUrl) {
      this.targetUrl = payload.pageUrl;
      this.finalUrl.set(payload.pageUrl);
    }
    if (payload.safety?.blocked) {
      this.detectedImages.set([]);
      this.selectedImageUrls.set([]);
      this.reportSafetyBlocked(payload.safety.detail || 'Doğrulama kapısı algılandı.');
      return;
    }

    const classified: ClassifiedBrowserImage[] = (payload.strips ?? []).map((s, idx) => ({
      index: idx,
      url: s.normalizedUrl || s.src,
      alt: `Sayfa #${idx + 1}`,
      isComicPage: s.isComicPage !== false,
      classificationReason: s.classificationReason || (s.isComicPage === false ? 'Diğer Görsel' : 'Bölüm Sayfası'),
    }));
    this.detectedImages.set(classified);
    const autoPages = classified.filter((c) => c.isComicPage).map((c) => c.url);
    this.selectedImageUrls.set(autoPages.length > 0 ? autoPages : classified.map((c) => c.url));
    this.statusMessage.set(
      `Native WebView2: ${autoPages.length} bölüm sayfası otomatik seçildi (${classified.length - autoPages.length} kapak/reklam elendi).`
    );
  }

  private applyHeuristicClassification(rawImages: BrowserImageCandidateDto[]): void {
    const nonPageRe = /thumb|cover|promo|discord|ko-fi|patreon|banner|avatar|logo|icon|badge|widget/i;
    const classified: ClassifiedBrowserImage[] = rawImages.map((img) => {
      const text = `${img.url} ${img.alt ?? ''}`;
      const isOther = nonPageRe.test(text);
      return {
        ...img,
        isComicPage: !isOther,
        classificationReason: isOther ? 'Kapak / Banner' : 'Bölüm Sayfası',
      };
    });
    this.detectedImages.set(classified);
    const autoPages = classified.filter((c) => c.isComicPage).map((c) => c.url);
    this.selectedImageUrls.set(autoPages.length > 0 ? autoPages : classified.map((c) => c.url));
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
    if (this.renderMode() === 'webview2' && this.isNativeDesktop()) {
      await this.captureFromNativeWebView(true, false);
      return;
    }
    if (this.renderMode() === 'cdp' && this.liveEngineAvailable() && this.sessionId()) {
      await this.translateCdpSessionStrips();
      return;
    }
    await this.translateSelectedImages();
  }

  async translateCdpSessionStrips(): Promise<void> {
    const sid = this.sessionId();
    if (!sid || this.busy()) return;
    const selected = this.selectedImageUrls();
    this.translateError.set(null);
    this.translatingProgress.set(
      `${selected.length || this.comicPageCount()} sayfa canlı oturumdan çekilip Türkçeye çevriliyor... Bitince okuyucu otomatik açılacak.`
    );
    this.busy.set(true);
    try {
      const jobId = await this.beginJobTracking(selected.length || this.comicPageCount());
      const res = await firstValueFrom(
        this.apiClient.translateBrowserSessionStrips(sid, {
          jobId,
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
      const msg = this.extractReadableError(err, 'Canlı oturumdan görseller çevrilemedi.');
      this.translateError.set(msg);
      this.statusMessage.set(msg);
    } finally {
      this.translatingProgress.set(null);
      this.endJobTracking();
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
    this.applyHeuristicClassification(state.images);
    this.detectedLinks.set(state.links);
    if (state.safetyBlocked) {
      this.reportSafetyBlocked(state.safetyReason ?? 'Doğrulama kapısı algılandı.');
    } else {
      this.safetyAlert.set(null);
      this.statusMessage.set(`${state.title} (${this.comicPageCount()} sayfa, ${state.links.length} bağlantı)`);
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

  selectOnlyComicPages(): void {
    this.selectedImageUrls.set(this.detectedImages().filter((i) => i.isComicPage).map((i) => i.url));
  }

  selectAllImages(): void {
    const visible = this.visibleStripImages().map((i) => i.url);
    this.selectedImageUrls.set(this.selectedImageUrls().length === visible.length ? [] : visible);
  }

  async translateSelectedImages(): Promise<void> {
    if (this.renderMode() === 'cdp' && this.liveEngineAvailable() && this.sessionId()) {
      await this.translateCdpSessionStrips();
      return;
    }
    const urls = this.selectedImageUrls();
    if (urls.length === 0 || this.busy()) return;
    if (this.isNativeDesktop()) {
      void this.desktopBridge.setVisibility(false);
    }
    this.translateError.set(null);
    this.busy.set(true);
    const runId = ++this.streamRunCounter;
    this.streamingTotalPages.set(urls.length);

    // Progressive Streaming: for chapters with > 4 strips, translate the first 3 strips first
    // so the Reader opens in ~6-9 seconds, then stream remaining strips in chunks of 5.
    const chunks: string[][] = [];
    if (urls.length <= 4) {
      chunks.push(urls);
    } else {
      chunks.push(urls.slice(0, 3));
      for (let i = 3; i < urls.length; i += 5) {
        chunks.push(urls.slice(i, i + 5));
      }
    }

    try {
      let pageOffset = 0;
      for (let cIdx = 0; cIdx < chunks.length; cIdx++) {
        if (this.streamRunCounter !== runId) break;
        const chunkUrls = chunks[cIdx];
        if (cIdx === 0) {
          this.translatingProgress.set(
            chunks.length > 1
              ? `Hızlı başlangıç: İlk ${chunkUrls.length} sayfa çevriliyor (toplam ${urls.length})... Hazır olunca okuyucu hemen açılacak.`
              : `${urls.length} çizgi roman sayfası indiriliyor, OCR & Türkçe çeviri yapılıyor... Tamamlanınca okuyucu otomatik açılacak.`
          );
        }
        const jobId = await this.beginJobTracking(chunkUrls.length);
        try {
          const res = await firstValueFrom(
            this.apiClient.translateRemoteImages({
              jobId,
              pageUrl: this.finalUrl() || this.targetUrl,
              imageUrls: chunkUrls,
              seriesTitle: this.seriesTitle,
              chapterNumber: this.startChapter,
              sourceLang: this.sourceLang,
              targetLang: 'tr',
              profile: 'StudioQuality',
              appendToChapter: cIdx > 0,
              pageIndexOffset: pageOffset,
            })
          );
          if (this.streamRunCounter !== runId) break;

          const reindexedPages = res.pages.map((p, idx) => ({
            ...p,
            pageIndex: pageOffset + idx,
          }));
          pageOffset += reindexedPages.length;

          if (cIdx === 0) {
            this.translatedResult.set({ ...res, pages: reindexedPages });
            this.translatingProgress.set(null);
            this.endJobTracking();
          } else {
            this.translatedResult.update((curr) =>
              curr ? { ...curr, pages: [...curr.pages, ...reindexedPages] } : { ...res, pages: reindexedPages }
            );
            this.endJobTracking();
          }
        } catch (chunkErr: unknown) {
          this.endJobTracking();
          if (cIdx === 0) {
            throw chunkErr;
          }
          // Non-fatal warning for background chunks: keep already-open reader alive and continue remaining chunks.
          const msg = this.extractReadableError(chunkErr, `Paket #${cIdx + 1} çevrilemedi.`);
          this.translateError.set(`Paket #${cIdx + 1} atlandı: ${msg}`);
        }
      }
    } catch (err: unknown) {
      const msg = this.extractReadableError(err, 'Görseller çevrilemedi.');
      this.translateError.set(msg);
      this.statusMessage.set(msg);
    } finally {
      this.translatingProgress.set(null);
      this.endJobTracking();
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
    this.translateError.set(null);
    this.translatingProgress.set(`${files.length} yakalanan kare Türkçeye çevriliyor...`);
    this.busy.set(true);
    try {
      const jobId = await this.beginJobTracking(files.length);
      const res = await firstValueFrom(
        this.apiClient.translatePages({
          jobId,
          files,
          seriesTitle: this.seriesTitle,
          chapterNumber: this.startChapter,
          sourceLang: this.sourceLang,
          targetLang: 'tr',
          profile: 'StudioQuality',
        })
      );
      this.translatedResult.set(res);
    } catch (err: unknown) {
      const msg = this.extractReadableError(err, 'Yakalanan kareler çevrilemedi.');
      this.translateError.set(msg);
      this.statusMessage.set(msg);
    } finally {
      this.translatingProgress.set(null);
      this.endJobTracking();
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

  private async beginJobTracking(totalPages: number): Promise<string> {
    const jobId =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
            const r = (Math.random() * 16) | 0;
            return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
          });
    this.signalr.clearProgress();
    this.activeJobId.set(jobId);
    this.jobTotalPages.set(totalPages);
    this.jobStartedAtMs.set(Date.now());
    this.nowTickMs.set(Date.now());
    this.estimatedTotalSec.set(Math.max(15, Math.round(Math.max(1, totalPages) * 7)));
    this.lastCalibratedPercent = 0;
    if (this.jobTimer) clearInterval(this.jobTimer);
    this.jobTimer = setInterval(() => {
      const now = Date.now();
      this.nowTickMs.set(now);
      const p = this.jobPercent();
      if (p > this.lastCalibratedPercent && p >= 30 && p < 100) {
        const el = Math.max(1, Math.round((now - this.jobStartedAtMs()) / 1000));
        const projectedTotal = Math.round((el * 100) / p);
        this.estimatedTotalSec.set(Math.max(el + 6, projectedTotal));
        this.lastCalibratedPercent = p;
      }
    }, 1000);
    try {
      await this.signalr.joinJobGroup(jobId);
    } catch {
      // İlerleme çubuğu isteğe bağlıdır; bağlantı kurulamazsa çeviri yine de çalışır.
    }
    return jobId;
  }

  private endJobTracking(): void {
    if (this.jobTimer) {
      clearInterval(this.jobTimer);
      this.jobTimer = null;
    }
    this.activeJobId.set(null);
  }

  private formatDuration(totalSeconds: number): string {
    const m = Math.floor(totalSeconds / 60);
    const s = totalSeconds % 60;
    return m > 0 ? `${m} dk ${s.toString().padStart(2, '0')} sn` : `${s} sn`;
  }

  private extractReadableError(err: unknown, fallback: string): string {
    if (err instanceof HttpErrorResponse) {
      const body = err.error as { error?: string; message?: string; detail?: string } | string | null;
      if (typeof body === 'string' && body.trim()) return body.trim();
      if (body && typeof body === 'object') {
        const msg = body.error || body.message || body.detail;
        if (msg) return msg;
      }
      return `Sunucu hatası (HTTP ${err.status}): ${err.message}`;
    }
    return err instanceof Error ? err.message : fallback;
  }
}
