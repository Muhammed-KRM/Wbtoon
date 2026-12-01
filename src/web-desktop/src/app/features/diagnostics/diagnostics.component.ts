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
    <div class="wb-dock-stack">
      <div class="wb-pane-header">
        <div>
          <h2><i class="ri-terminal-box-line"></i> DB TANILAMA, FONKSİYON TRACE &amp; MALİYET KONSOLU</h2>
          <p class="wb-sub">Masaüstü İstasyon: .NET 10 + Python adımları, VRAM ve sistem hataları.</p>
        </div>
        <div class="tab-group">
          <button type="button" class="wb-btn-tab" [class.active]="activeTab() === 'traces'" (click)="activeTab.set('traces')">
            <i class="ri-route-line"></i> İzlemeler ({{ traces().length }})
          </button>
          <button type="button" class="wb-btn-tab" [class.active]="activeTab() === 'exceptions'" (click)="activeTab.set('exceptions')">
            <i class="ri-bug-line"></i> Hatalar ({{ exceptions().length }})
          </button>
          <button type="button" class="wb-icon-sq" (click)="refresh()" data-tip="Trace Kayıtlarını Yenile">
            <i class="ri-refresh-line"></i>
          </button>
        </div>
      </div>

      <section class="wb-pane">
        @if (errorMessage(); as err) {
          <div class="wb-banner error">{{ err }}</div>
        }

        @if (activeTab() === 'traces') {
          <div class="wb-table-wrap">
            <table class="wb-table">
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
                  <tr class="clickable" [class.selected-row]="selectedTraceId() === t.traceId" (click)="selectTrace(t.traceId)">
                    <td><strong>{{ t.operationName }}</strong></td>
                    <td><span class="wb-tag" [class.live]="t.finalStatus === 'Success'">{{ t.finalStatus }}</span></td>
                    <td>{{ t.clientPlatform }}</td>
                    <td>{{ t.totalDurationMs }} ms</td>
                    <td>{{ t.startedAt | date: 'short' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          @for (ex of exceptions(); track ex.id) {
            <details class="ex-box">
              <summary>
                <strong>{{ ex.serviceName }}.{{ ex.className }}.{{ ex.methodName }}</strong>
                <span>{{ ex.exceptionType }} — {{ ex.message }}</span>
                <small>{{ ex.createdAt | date: 'short' }}</small>
              </summary>
              <pre class="mini-pre">{{ ex.stackTrace }}</pre>
              <small>Değişkenler: {{ ex.variablesAtCrashJson }}</small>
            </details>
          } @empty {
            <p class="wb-sub">Kayıtlı sistem hatası bulunmuyor.</p>
          }
        }
      </section>

      @if (selectedTraceId(); as traceId) {
        <div class="wb-pane-header">
          <h3><i class="ri-git-branch-line"></i> TRACE DETAYI: {{ traceId }}</h3>
          <button type="button" class="wb-btn-secondary" (click)="selectedTraceId.set(null)">✕ Detayı Kapat</button>
        </div>

        <section class="wb-pane">
          <h4>Fonksiyon Adımları (.NET + Python — {{ steps().length }})</h4>
          <div class="wb-table-wrap">
            <table class="wb-table">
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
                    <td><span class="wb-tag live">{{ s.status }}</span></td>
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
                  <strong>{{ tm.latencyMs }} ms • {{ tm.cacheHit ? 'CACHE' : tm.bubbleCount + ' balon' }}</strong>
                </div>
              } @empty {
                <p class="wb-sub">Aşama telemetri kaydı yok.</p>
              }
            </div>
            <div>
              <h4>Dış API / LLM Çağrıları ({{ apiCalls().length }})</h4>
              @for (call of apiCalls(); track call.id) {
                <div class="metric-row">
                  <span>{{ call.providerName }} • {{ call.modelId }}</span>
                  <strong>HTTP {{ call.httpStatusCode }} • {{ call.latencyMs }} ms</strong>
                </div>
              } @empty {
                <p class="wb-sub">Dış API çağrı kaydı yok.</p>
              }
            </div>
          </div>
        </section>
      }
    </div>
  `,
  styles: [
    `
      .tab-group { display: flex; flex-wrap: wrap; gap: 0.45rem; align-items: center; }
      tr.clickable { cursor: pointer; }
      tr.clickable:hover, tr.selected-row { background: var(--wb-subbar-30); }
      h4 { margin: 0.85rem 0 0.45rem; font-family: var(--wb-font-mono); font-size: 0.82rem; }
      .mini-pre { margin: 0.4rem 0 0; padding: 0.5rem; border: 1px solid var(--wb-border); background: var(--wb-bg-60); font-size: 0.74rem; white-space: pre-wrap; word-break: break-word; }
      .split-tables { display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: 1rem; margin-top: 0.75rem; }
      .metric-row { display: flex; justify-content: space-between; padding: 0.45rem 0.6rem; border: 1px solid var(--wb-border); background: var(--wb-elevated-60); margin-bottom: 0.35rem; font-size: 0.82rem; }
      .ex-box { padding: 0.75rem; border: 2px solid var(--wb-danger-bg); background: var(--wb-elevated-60); margin-bottom: 0.6rem; }
      .ex-box summary { display: flex; flex-wrap: wrap; gap: 0.6rem; cursor: pointer; }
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
    if (traceParam) void this.selectTrace(traceParam);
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
