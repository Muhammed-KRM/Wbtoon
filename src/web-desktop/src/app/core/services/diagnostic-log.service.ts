import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import {
  ExecutionTraceDto,
  ExternalApiCallLogDto,
  FunctionStepLogDto,
  PipelineStageTelemetryDto,
  SystemExceptionLogDto,
} from '../models/wbtoon.models';
import { ApiClientService } from './api-client.service';

@Injectable({ providedIn: 'root' })
export class DiagnosticLogService {
  private readonly http = inject(HttpClient);
  private readonly apiClient = inject(ApiClientService);

  getTraces(limit = 50): Observable<ExecutionTraceDto[]> {
    const params = new HttpParams().set('limit', String(limit));
    return this.http.get<ExecutionTraceDto[]>(`${this.apiClient.apiBaseUrl}/diagnostics/traces`, { params });
  }

  getTraceSteps(traceId: string): Observable<FunctionStepLogDto[]> {
    return this.http.get<FunctionStepLogDto[]>(
      `${this.apiClient.apiBaseUrl}/diagnostics/traces/${traceId}/steps`
    );
  }

  getTraceTelemetry(traceId: string): Observable<PipelineStageTelemetryDto[]> {
    return this.http.get<PipelineStageTelemetryDto[]>(
      `${this.apiClient.apiBaseUrl}/diagnostics/traces/${traceId}/telemetry`
    );
  }

  getTraceExternalCalls(traceId: string): Observable<ExternalApiCallLogDto[]> {
    return this.http.get<ExternalApiCallLogDto[]>(
      `${this.apiClient.apiBaseUrl}/diagnostics/traces/${traceId}/api-calls`
    );
  }

  getExceptions(limit = 50, unresolvedOnly = false): Observable<SystemExceptionLogDto[]> {
    const params = new HttpParams()
      .set('limit', String(limit))
      .set('unresolvedOnly', String(unresolvedOnly));
    return this.http.get<SystemExceptionLogDto[]>(`${this.apiClient.apiBaseUrl}/diagnostics/exceptions`, {
      params,
    });
  }

  reportClientEvent(
    traceId: string,
    className: string,
    methodName: string,
    status: string,
    durationMs: number,
    details: unknown
  ): Observable<void> {
    return this.http.post<void>(`${this.apiClient.apiBaseUrl}/diagnostics/worker-events`, {
      traceId,
      serviceName: 'Wbtoon.WebDesktop',
      className,
      methodName,
      inputArgs: null,
      localVars: details,
      returnSummary: null,
      durationMs,
      vramUsedMb: 0,
      status,
    });
  }
}
