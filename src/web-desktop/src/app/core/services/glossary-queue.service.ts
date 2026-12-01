import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import {
  DownloadQueueItemDto,
  EnqueueChapterDownloadItem,
  GlossaryTermDto,
  SeriesDto,
  StorageTargetType,
  TranslationJobDto,
  UpsertGlossaryTermRequest,
} from '../models/wbtoon.models';
import { ApiClientService } from './api-client.service';

@Injectable({ providedIn: 'root' })
export class GlossaryQueueService {
  private readonly http = inject(HttpClient);
  private readonly apiClient = inject(ApiClientService);

  getSeries(): Observable<SeriesDto[]> {
    return this.http.get<SeriesDto[]>(`${this.apiClient.apiBaseUrl}/series`);
  }

  createOrUpdateSeries(
    title: string,
    sourceLang: string,
    targetLang: string,
    storageTarget: StorageTargetType,
    storageFolderRef?: string | null
  ): Observable<SeriesDto> {
    return this.http.post<SeriesDto>(`${this.apiClient.apiBaseUrl}/series`, {
      title,
      sourceLang,
      targetLang,
      storageTarget,
      storageFolderRef: storageFolderRef || null,
    });
  }

  updateSeriesStorage(
    seriesId: string,
    storageTarget: StorageTargetType,
    storageFolderRef?: string | null
  ): Observable<SeriesDto> {
    return this.http.patch<SeriesDto>(`${this.apiClient.apiBaseUrl}/series/${seriesId}/storage`, {
      storageTarget,
      storageFolderRef: storageFolderRef || null,
    });
  }

  getGlossary(seriesId: string, search?: string): Observable<GlossaryTermDto[]> {
    let params = new HttpParams();
    if (search?.trim()) {
      params = params.set('search', search.trim());
    }
    return this.http.get<GlossaryTermDto[]>(`${this.apiClient.apiBaseUrl}/series/${seriesId}/glossary`, {
      params,
    });
  }

  upsertTerm(seriesId: string, req: UpsertGlossaryTermRequest): Observable<GlossaryTermDto> {
    return this.http.put<GlossaryTermDto>(`${this.apiClient.apiBaseUrl}/series/${seriesId}/glossary`, req);
  }

  deleteTerm(seriesId: string, termId: string): Observable<void> {
    return this.http.delete<void>(`${this.apiClient.apiBaseUrl}/series/${seriesId}/glossary/${termId}`);
  }

  importGlossary(seriesId: string, terms: UpsertGlossaryTermRequest[]): Observable<{ imported: number }> {
    return this.http.post<{ imported: number }>(
      `${this.apiClient.apiBaseUrl}/series/${seriesId}/glossary/import`,
      terms
    );
  }

  getJobs(limit = 50): Observable<TranslationJobDto[]> {
    const params = new HttpParams().set('limit', String(limit));
    return this.http.get<TranslationJobDto[]>(`${this.apiClient.apiBaseUrl}/jobs`, { params });
  }

  recoverZombies(staleSeconds = 60): Observable<{ recovered: number }> {
    const params = new HttpParams().set('staleSeconds', String(staleSeconds));
    return this.http.post<{ recovered: number }>(`${this.apiClient.apiBaseUrl}/jobs/recover-zombies`, null, {
      params,
    });
  }

  getQueue(limit = 100): Observable<DownloadQueueItemDto[]> {
    const params = new HttpParams().set('limit', String(limit));
    return this.http.get<DownloadQueueItemDto[]>(`${this.apiClient.apiBaseUrl}/downloads`, { params });
  }

  enqueueDownloads(chapters: EnqueueChapterDownloadItem[]): Observable<DownloadQueueItemDto[]> {
    return this.http.post<DownloadQueueItemDto[]>(`${this.apiClient.apiBaseUrl}/downloads/enqueue`, { chapters });
  }

  pauseDownload(itemId: string): Observable<DownloadQueueItemDto> {
    return this.http.post<DownloadQueueItemDto>(`${this.apiClient.apiBaseUrl}/downloads/${itemId}/pause`, null);
  }

  resumeDownload(itemId: string): Observable<DownloadQueueItemDto> {
    return this.http.post<DownloadQueueItemDto>(`${this.apiClient.apiBaseUrl}/downloads/${itemId}/resume`, null);
  }

  retryDownload(itemId: string): Observable<DownloadQueueItemDto> {
    return this.http.post<DownloadQueueItemDto>(`${this.apiClient.apiBaseUrl}/downloads/${itemId}/retry`, null);
  }
}
