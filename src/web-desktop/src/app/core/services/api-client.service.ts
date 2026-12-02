import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable } from 'rxjs';
import {
  BrowserInspectResponseDto,
  BrowserSessionInputDto,
  BrowserSessionOpenRequestDto,
  BrowserSessionStateDto,
  ChapterDetailDto,
  ChapterSummaryDto,
  LiveScreenTranslateRequestDto,
  LiveScreenTranslateResponseDto,
  NormalizedTextLayer,
  TranslateBrowserSessionRequestDto,
  TranslatedPageResultDto,
  TranslatePagesResponseDto,
  TranslateRemoteImagesRequestDto,
  TranslationQualityProfile,
} from '../models/wbtoon.models';

const STORAGE_KEY_API_ORIGIN = 'wbtoon.apiOrigin';
const DEFAULT_API_ORIGIN = 'http://localhost:5301';

export interface TranslateUploadPayload {
  files: File[];
  seriesTitle: string;
  chapterNumber: number;
  sourceLang: string;
  targetLang: string;
  profile: TranslationQualityProfile;
  jobId?: string;
}

@Injectable({ providedIn: 'root' })
export class ApiClientService {
  private readonly http = inject(HttpClient);
  readonly apiOrigin = signal<string>(this.loadInitialOrigin());

  get apiBaseUrl(): string {
    return `${this.apiOrigin()}/api/v1`;
  }

  setApiOrigin(origin: string): void {
    const normalized = this.normalizeOrigin(origin);
    this.apiOrigin.set(normalized);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY_API_ORIGIN, normalized);
    }
  }

  checkHealth(): Observable<{ status: string; service: string }> {
    return this.http.get<{ status: string; service: string }>(`${this.apiOrigin()}/health`);
  }

  translatePages(payload: TranslateUploadPayload): Observable<TranslatePagesResponseDto> {
    const formData = new FormData();
    for (const file of payload.files) {
      formData.append('files', file, file.name);
    }
    formData.append('seriesTitle', payload.seriesTitle.trim() || 'Untitled Series');
    formData.append('chapterNumber', String(payload.chapterNumber));
    formData.append('sourceLang', payload.sourceLang);
    formData.append('targetLang', payload.targetLang);
    formData.append('profile', payload.profile);
    if (payload.jobId) {
      formData.append('jobId', payload.jobId);
    }

    return this.http.post<TranslatePagesResponseDto>(`${this.apiBaseUrl}/translate/pages`, formData);
  }

  translateLiveScreen(payload: LiveScreenTranslateRequestDto): Observable<LiveScreenTranslateResponseDto> {
    return this.http.post<LiveScreenTranslateResponseDto>(`${this.apiBaseUrl}/translate/live`, payload);
  }

  inspectBrowserUrl(url: string): Observable<BrowserInspectResponseDto> {
    return this.http.get<BrowserInspectResponseDto>(`${this.apiBaseUrl}/browser/inspect`, {
      params: { url },
    });
  }

  buildBrowserImageProxyUrl(imageUrl: string, refererUrl?: string | null): string {
    const ref = refererUrl ? `&referer=${encodeURIComponent(refererUrl)}` : '';
    return `${this.apiBaseUrl}/browser/image?url=${encodeURIComponent(imageUrl)}${ref}`;
  }

  translateRemoteImages(payload: TranslateRemoteImagesRequestDto): Observable<TranslatePagesResponseDto> {
    return this.http.post<TranslatePagesResponseDto>(`${this.apiBaseUrl}/browser/translate`, payload);
  }

  openBrowserSession(payload: BrowserSessionOpenRequestDto): Observable<BrowserSessionStateDto> {
    return this.http.post<BrowserSessionStateDto>(`${this.apiBaseUrl}/browser/session`, payload);
  }

  sendBrowserSessionInput(sessionId: string, payload: BrowserSessionInputDto): Observable<BrowserSessionStateDto> {
    return this.http.post<BrowserSessionStateDto>(`${this.apiBaseUrl}/browser/session/${encodeURIComponent(sessionId)}/input`, payload);
  }

  captureBrowserSessionStrips(sessionId: string): Observable<BrowserSessionStateDto> {
    return this.http.post<BrowserSessionStateDto>(`${this.apiBaseUrl}/browser/session/${encodeURIComponent(sessionId)}/capture`, {});
  }

  translateBrowserSessionStrips(
    sessionId: string,
    payload: TranslateBrowserSessionRequestDto
  ): Observable<TranslatePagesResponseDto> {
    return this.http.post<TranslatePagesResponseDto>(
      `${this.apiBaseUrl}/browser/session/${encodeURIComponent(sessionId)}/translate`,
      payload
    );
  }

  closeBrowserSession(sessionId: string): Observable<void> {
    return this.http.delete<void>(`${this.apiBaseUrl}/browser/session/${encodeURIComponent(sessionId)}`);
  }

  launchNativeDesktopWindow(url?: string): Observable<{ launched: boolean; executable?: string; error?: string }> {
    return this.http.post<{ launched: boolean; executable?: string; error?: string }>(
      `${this.apiBaseUrl}/browser/launch-desktop`,
      { url: url || null }
    );
  }

  getChapters(): Observable<ChapterSummaryDto[]> {
    return this.http.get<ChapterSummaryDto[]>(`${this.apiBaseUrl}/translate/chapters`);
  }

  getChapterDetail(chapterId: string): Observable<ChapterDetailDto> {
    return this.http.get<ChapterDetailDto>(`${this.apiBaseUrl}/translate/chapters/${chapterId}`);
  }

  reRenderPageLayers(
    chapterId: string,
    pageIndex: number,
    layers: NormalizedTextLayer[]
  ): Observable<TranslatedPageResultDto> {
    return this.http.put<TranslatedPageResultDto>(
      `${this.apiBaseUrl}/chapters/${chapterId}/pages/${pageIndex}/layers`,
      {
        layers: layers.map((l) => ({
          blockId: l.blockId,
          bbox: l.bbox,
          sourceText: l.sourceText,
          translatedText: l.translatedText,
          fontSize: l.fontSize,
          textColorHex: l.textColor,
          fontFamily: l.fontFamily,
          fontWeight: l.fontWeight,
          isItalic: l.isItalic,
          strokeColorHex: l.strokeColor,
          strokeWidth: l.strokeWidth,
          rotationDeg: l.rotationDeg,
          containerType: l.containerType,
        })),
      }
    );
  }

  buildExportUrl(chapterId: string, format: 'cbz' | 'pdf' | 'psd'): string {
    return `${this.apiBaseUrl}/chapters/${chapterId}/export?format=${format}`;
  }

  buildStorageUrl(storageKey: string | null | undefined): string {
    if (!storageKey) {
      return '';
    }
    const clean = storageKey.replace(/^\/+/, '');
    const encoded = clean
      .split('/')
      .map((part) => encodeURIComponent(part))
      .join('/');
    return `${this.apiBaseUrl}/translate/storage/${encoded}`;
  }

  private loadInitialOrigin(): string {
    if (typeof localStorage === 'undefined') {
      return DEFAULT_API_ORIGIN;
    }
    const saved = localStorage.getItem(STORAGE_KEY_API_ORIGIN);
    return saved ? this.normalizeOrigin(saved) : DEFAULT_API_ORIGIN;
  }

  private normalizeOrigin(origin: string): string {
    const trimmed = origin.trim().replace(/\/+$/, '');
    return trimmed || DEFAULT_API_ORIGIN;
  }
}
