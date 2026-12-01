import { CommonModule, DatePipe } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import {
  ExecutionTraceDto,
  ExternalApiCallLogDto,
  FunctionStepLogDto,
  PipelineStageTelemetryDto,
  SystemExceptionLogDto,
} from '../../core/models/wbtoon.models';
import { DiagnosticLogService } from '../../core/services/diagnostic-log.service';

@Component({
  selector: 'app-diagnostics',
  standalone: true,
  imports: [CommonModule, DatePipe],
  template: `
    <div class="diag-page">
      <section class="panel">
        <div class="header-row">
          <div>
            <h2>DB Tanılama, Fonksiyon Trace & Maliyet Konsolu</h2>
            <p class="subtitle">
              .NET 10 ve Python AI Worker adımlarını, VRAM kullanımını, dış LLM çağrılarını ve sistem hatalarını PostgreSQL LogDbContext üzerinden inceleyin.
            </p>
          </div>
          <div class="tabs">
            <button
              type="button"
              class="btn-tab"
              [class.active]="activeTab() === 'traces'"
              (click)="activeTab.set('traces')"
            >
              İzlemeler ({{ traces().length }})
            </button>
            <button
              type="button"
              class="btn-tab"
              [class.active]="activeTab() === 'exceptions'"
              (click)="activeTab.set('exceptions')"
            >
              Sistem Hataları ({{ exceptions().length }})
            </button>
            <button type="button" class="btn-secondary" (click)="refresh()">Yenile</button>
          </div>
        </div>

        @if (errorMessage(); as err) {
          <p class="error-text">{{ err }}</p>
        }

        @if (activeTab() === 'traces') {
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>İşlem</th>
                  <th>Durum</th>
                  <th>Platform</th>
                  <th>Süre (ms)</th>
                  <th>Başlangıç</th>
                </tr>
              </thead>
              <tbody>
                @for (t of traces(); track t.traceId) {
                  <tr
                    class="clickable"
                    [class.selected]="selectedTraceId() === t.traceId"
                    (click)="selectTrace(t.traceId)"
                  >
                    <td>{{ t.operationName }}</td>
                    <td>
                      <span class="pill" [class.ok]="t.finalStatus === 'Success'">{{ t.finalStatus }}</span>
                    </td>
                    <td>{{ t.clientPlatform }}</td>
                    <td>{{ t.totalDurationMs }} ms</td>
                    <td>{{ t.startedAt | date: 'short' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <div class="exceptions-list">
            @for (ex of exceptions(); track ex.id) {
              <details class="ex-card">
                <summary>
                  <strong>{{ ex.serviceName }}.{{ ex.className }}.{{ ex.methodName }}</strong>
                  <span>{{ ex.exceptionType }} — {{ ex.message }}</span>
                  <small>{{ ex.createdAt | date: 'short' }}</small>
                </summary>
                <pre>{{ ex.stackTrace }}</pre>
                <small>Değişkenler: {{ ex.variablesAtCrashJson }}</small>
              </details>
            } @empty {
              <p class="muted">Kayıtlı sistem hatası bulunmuyor.</p>
            }
          </div>
        }
      </section>

      @if (selectedTraceId(); as traceId) {
        <section class="panel">
          <h3>Trace Detayı: {{ traceId }}</h3>

          <h4>Fonksiyon Adımları (.NET + Python — {{ steps().length }})</h4>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Servis / Sınıf / Metot</th>
                  <th>Süre</th>
                  <th>VRAM</th>
                  <th>Durum</th>
                  <th>Detay</th>
                </tr>
              </thead>
              <tbody>
                @for (s of steps(); track s.id) {
                  <tr>
                    <td>{{ s.sequenceNo }}</td>
                    <td>{{ s.serviceName }} / {{ s.className }}.{{ s.methodName }}</td>
                    <td>{{ s.durationMs }} ms</td>
                    <td>{{ s.vramUsedMb }} MB</td>
                    <td>{{ s.status }}</td>
                    <td>
                      <details>
                        <summary>JSON Gör</summary>
                        <pre class="mini-pre">Args: {{ s.inputArgsMaskedJson }}
Vars: {{ s.localVarsSnapshotJson }}
Ret: {{ s.returnSummaryJson }}</pre>
                      </details>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          <div class="split-tables">
            <div>
              <h4>Aşama Telemetrisi ({{ telemetry().length }})</h4>
              @for (tm of telemetry(); track tm.id) {
                <div class="metric-row">
                  <span>P{{ tm.pageIndex }} • {{ tm.stageName }} ({{ tm.modelUsed }})</span>
                  <span>{{ tm.latencyMs }} ms • {{ tm.cacheHit ? 'CACHE' : tm.bubbleCount + ' balon' }}</span>
                </div>
              } @empty {
                <p class="muted">Aşama telemetri kaydı yok.</p>
              }
            </div>

            <div>
              <h4>Dış API / LLM Çağrıları ({{ apiCalls().length }})</h4>
              @for (call of apiCalls(); track call.id) {
                <div class="metric-row">
                  <span>{{ call.providerName }} • {{ call.modelId }}</span>
                  <span>HTTP {{ call.httpStatusCode }} • {{ call.latencyMs }} ms</span>
                </div>
              } @empty {
                <p class="muted">Dış API çağrı kaydı yok.</p>
              }
            </div>
          </div>
        </section>
      }
    </div>
  `,
  styles: [
    `
      .diag-page {
        display: flex;
        flex-direction: column;
        gap: 1.25rem;
      }
      .panel {
        padding: 1.25rem;
        border-radius: 14px;
        background: rgba(15, 23, 42, 0.82);
        border: 1px solid rgba(148, 163, 184, 0.2);
      }
      .header-row {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: flex-start;
        gap: 0.75rem;
        margin-bottom: 1rem;
      }
      h2,
      h3,
      h4 {
        margin: 0 0 0.45rem;
      }
      h4 {
        margin-top: 1rem;
        color: #cbd5e1;
      }
      .subtitle,
      .muted {
        margin: 0;
        color: #94a3b8;
        font-size: 0.88rem;
      }
      .tabs {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
      }
      .btn-tab,
      .btn-secondary {
        padding: 0.45rem 0.85rem;
        border-radius: 8px;
        border: 1px solid rgba(148, 163, 184, 0.3);
        background: #1e293b;
        color: #cbd5e1;
        cursor: pointer;
      }
      .btn-tab.active {
        background: #2563eb;
        border-color: #3b82f6;
        color: #ffffff;
      }
      .table-wrap {
        overflow-x: auto;
      }
      table {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.85rem;
      }
      th,
      td {
        text-align: left;
        padding: 0.55rem 0.6rem;
        border-bottom: 1px solid rgba(148, 163, 184, 0.14);
      }
      th {
        color: #94a3b8;
        font-weight: 600;
      }
      tr.clickable {
        cursor: pointer;
      }
      tr.clickable:hover,
      tr.selected {
        background: rgba(37, 99, 235, 0.16);
      }
      .pill {
        padding: 0.18rem 0.5rem;
        border-radius: 6px;
        background: rgba(245, 158, 11, 0.2);
        color: #fcd34d;
        font-size: 0.78rem;
      }
      .pill.ok {
        background: rgba(16, 185, 129, 0.2);
        color: #6ee7b7;
      }
      .mini-pre,
      .ex-card pre {
        margin: 0.4rem 0 0;
        padding: 0.55rem;
        border-radius: 8px;
        background: #020617;
        font-size: 0.75rem;
        white-space: pre-wrap;
        word-break: break-word;
      }
      .split-tables {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
        gap: 1rem;
      }
      .metric-row {
        display: flex;
        justify-content: space-between;
        padding: 0.45rem 0.6rem;
        border-radius: 8px;
        background: #020617;
        margin-bottom: 0.4rem;
        font-size: 0.82rem;
      }
      .ex-card {
        padding: 0.75rem;
        border-radius: 10px;
        background: #020617;
        border: 1px solid rgba(239, 68, 68, 0.3);
        margin-bottom: 0.65rem;
      }
      .ex-card summary {
        display: flex;
        flex-wrap: wrap;
        gap: 0.65rem;
        cursor: pointer;
      }
      .error-text {
        color: #fca5a5;
      }
    `,
  ],
})
export class DiagnosticsComponent implements OnInit {
  private readonly diagService = inject(DiagnosticLogService);
  private readonly route = inject(ActivatedRoute);

  readonly activeTab = signal<'traces' | 'exceptions'>('traces');
  readonly traces = signal<ExecutionTraceDto[]>([]);
  readonly exceptions = signal<SystemExceptionLogDto[]>([]);
  readonly selectedTraceId = signal<string | null>(null);
  readonly steps = signal<FunctionStepLogDto[]>([]);
  readonly telemetry = signal<PipelineStageTelemetryDto[]>([]);
  readonly apiCalls = signal<ExternalApiCallLogDto[]>([]);
  readonly errorMessage = signal<string | null>(null);

  ngOnInit(): void {
    void this.refresh();
    const traceParam = this.route.snapshot.queryParamMap.get('traceId');
    if (traceParam) {
      void this.selectTrace(traceParam);
    }
  }

  async refresh(): Promise<void> {
    this.errorMessage.set(null);
    try {
      const [traceList, exList] = await Promise.all([
        firstValueFrom(this.diagService.getTraces(40)),
        firstValueFrom(this.diagService.getExceptions(40)),
      ]);
      this.traces.set(traceList);
      this.exceptions.set(exList);
      if (!this.selectedTraceId() && traceList.length > 0) {
        await this.selectTrace(traceList[0].traceId);
      }
    } catch (err: unknown) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Tanılama logları yüklenemedi.');
    }
  }

  async selectTrace(traceId: string): Promise<void> {
    this.selectedTraceId.set(traceId);
    try {
      const [stepList, teleList, callList] = await Promise.all([
        firstValueFrom(this.diagService.getTraceSteps(traceId)),
        firstValueFrom(this.diagService.getTraceTelemetry(traceId)),
        firstValueFrom(this.diagService.getTraceExternalCalls(traceId)),
      ]);
      this.steps.set(stepList);
      this.telemetry.set(teleList);
      this.apiCalls.set(callList);
    } catch (err: unknown) {
      this.errorMessage.set(err instanceof Error ? err.message : 'Trace adımları yüklenemedi.');
    }
  }
}
