import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import {
  AiProviderSettingsResponseDto,
  ProviderModelsResponseDto,
  ProviderTestRequestDto,
  ProviderTestResultDto,
  UpdateAiProviderSettingsRequest,
} from '../models/wbtoon.models';
import { ApiClientService } from './api-client.service';

@Injectable({ providedIn: 'root' })
export class SettingsService {
  private readonly http = inject(HttpClient);
  private readonly apiClient = inject(ApiClientService);

  getAiSettings(): Observable<AiProviderSettingsResponseDto> {
    return this.http.get<AiProviderSettingsResponseDto>(`${this.apiClient.apiBaseUrl}/settings/ai`);
  }

  updateAiSettings(request: UpdateAiProviderSettingsRequest): Observable<AiProviderSettingsResponseDto> {
    return this.http.put<AiProviderSettingsResponseDto>(`${this.apiClient.apiBaseUrl}/settings/ai`, request);
  }

  getModels(provider?: string): Observable<ProviderModelsResponseDto> {
    let params = new HttpParams();
    if (provider) {
      params = params.set('provider', provider);
    }
    return this.http.get<ProviderModelsResponseDto>(`${this.apiClient.apiBaseUrl}/settings/ai/models`, {
      params,
    });
  }

  testProvider(request: ProviderTestRequestDto): Observable<ProviderTestResultDto> {
    return this.http.post<ProviderTestResultDto>(`${this.apiClient.apiBaseUrl}/settings/ai/test`, request);
  }
}
