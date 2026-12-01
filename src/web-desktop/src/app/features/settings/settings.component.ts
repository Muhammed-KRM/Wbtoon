import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import {
  ModelCatalogEntryDto,
  PipelineStageType,
  ProviderEndpointUpdateDto,
  ProviderTestResultDto,
  StageModelAssignmentDto,
} from '../../core/models/wbtoon.models';
import { ApiClientService } from '../../core/services/api-client.service';
import { SettingsService } from '../../core/services/settings.service';

interface EditableProvider {
  provider: string;
  baseUrl: string;
  maskedApiKey: string | null;
  hasApiKey: boolean;
  isEnabled: boolean;
  newApiKey: string;
  clearApiKey: boolean;
}

const ORDERED_STAGES: PipelineStageType[] = [
  'Detect',
  'Ocr',
  'Inpaint',
  'LiveLlm',
  'StudioLlm',
  'GlossaryQcLlm',
];

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="settings-page">
      <section class="panel">
        <div class="header-row">
          <div>
            <h2>6 Aşamalı AI Model & Proxy Ayarları</h2>
            <p class="subtitle">
              Backend adresi, Antigravity Proxy / Gemini / OpenAI / Ollama uçları ve her pipeline aşamasının modeli burada yönetilir.
            </p>
          </div>
          <div class="preset-row">
            <button type="button" class="btn-secondary" (click)="applyPreset('antigravity-flash')">
              Ön-Ayar: Gemini 3.8 Flash Tiered
            </button>
            <button type="button" class="btn-secondary" (click)="applyPreset('gemini4-argon')">
              Ön-Ayar: Gemini 4 Argon / Carbon
            </button>
            <button type="button" class="btn-primary" [disabled]="isSaving()" (click)="saveAll()">
              {{ isSaving() ? 'Kaydediliyor...' : 'Ayarları Kaydet' }}
            </button>
          </div>
        </div>

        <div class="origin-box">
          <label>
            <span>Backend API Adresi (.NET 10)</span>
            <input type="url" [(ngModel)]="backendOrigin" placeholder="http://localhost:5301" />
          </label>
          <button type="button" class="btn-secondary" (click)="applyBackendOrigin()">
            Adresi Uygula & Yenile
          </button>

          <label class="switch-label">
            <input type="checkbox" [(ngModel)]="allowFallback" />
            <span>Birincil sağlayıcı düşerse ikincil modele otomatik geç (Fallback kilidi)</span>
          </label>
        </div>

        @if (statusMessage(); as msg) {
          <div class="status-banner" [class.error]="isError()">{{ msg }}</div>
        }
      </section>

      <section class="panel">
        <h3>6 Aşamalı Pipeline Model Atamaları</h3>
        <div class="stages-grid">
          @for (stage of stages(); track stage.stage) {
            <div class="sub-card">
              <div class="sub-head">
                <strong>{{ stage.stage }}</strong>
                <button type="button" class="btn-xs" (click)="fetchModels(stage.provider)">
                  /models Listele
                </button>
              </div>
              <label>
                <span>Sağlayıcı</span>
                <select [(ngModel)]="stage.provider">
                  @for (p of providerNames(); track p) {
                    <option [value]="p">{{ p }}</option>
                  }
                </select>
              </label>
              <label>
                <span>Model ID</span>
                <input
                  type="text"
                  [(ngModel)]="stage.modelId"
                  list="wbtoon-model-suggestions"
                  placeholder="Model ID"
                />
              </label>
              <div class="two-col">
                <label>
                  <span>Temperature</span>
                  <input type="number" step="0.1" min="0" max="2" [(ngModel)]="stage.temperature" />
                </label>
                <label>
                  <span>Max Tokens</span>
                  <input type="number" step="128" min="64" [(ngModel)]="stage.maxTokens" />
                </label>
              </div>
            </div>
          }
        </div>
        <datalist id="wbtoon-model-suggestions">
          @for (m of catalogModels(); track m.modelId + m.provider) {
            <option [value]="m.modelId">{{ m.displayName }} ({{ m.provider }})</option>
          }
        </datalist>
      </section>

      <section class="panel">
        <h3>Sağlayıcı Uçları, Şifreli API Anahtarları ve Bağlantı Testi</h3>
        <div class="providers-grid">
          @for (p of providers(); track p.provider) {
            <div class="sub-card">
              <div class="sub-head">
                <strong>{{ p.provider }}</strong>
                <label class="inline-check">
                  <input type="checkbox" [(ngModel)]="p.isEnabled" />
                  <span>Aktif</span>
                </label>
              </div>

              <label>
                <span>Base URL</span>
                <input type="url" [(ngModel)]="p.baseUrl" />
              </label>

              <label>
                <span>
                  API Anahtarı
                  @if (p.maskedApiKey) {
                    <small class="masked">({{ p.maskedApiKey }})</small>
                  }
                </span>
                <input
                  type="password"
                  [(ngModel)]="p.newApiKey"
                  placeholder="Boş bırakılırsa mevcut şifreli anahtar korunur"
                />
              </label>

              <div class="provider-actions">
                <button type="button" class="btn-xs" (click)="testProvider(p)">
                  Bağlantıyı Test Et
                </button>
                <button type="button" class="btn-xs" (click)="fetchModels(p.provider)">
                  Modelleri Getir
                </button>
              </div>

              @if (testResults()[p.provider]; as tr) {
                <div class="test-badge" [class.fail]="!tr.success">
                  HTTP {{ tr.httpStatusCode }} • {{ tr.latencyMs }} ms • {{ tr.message ?? tr.status }}
                </div>
              }
            </div>
          }
        </div>
      </section>
    </div>
  `,
  styles: [
    `
      .settings-page {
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
      h3 {
        margin: 0 0 0.35rem;
      }
      .subtitle {
        margin: 0;
        color: #94a3b8;
        font-size: 0.9rem;
      }
      .preset-row {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
      }
      .origin-box {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 0.85rem;
      }
      .origin-box label,
      .sub-card label {
        display: flex;
        flex-direction: column;
        gap: 0.3rem;
        font-size: 0.82rem;
        color: #cbd5e1;
      }
      .origin-box input[type='url'],
      .sub-card input,
      .sub-card select {
        padding: 0.48rem 0.65rem;
        border-radius: 8px;
        border: 1px solid rgba(148, 163, 184, 0.25);
        background: #020617;
        color: #f8fafc;
        min-width: 220px;
      }
      .sub-card input,
      .sub-card select {
        min-width: 0;
        width: 100%;
        box-sizing: border-box;
      }
      .switch-label,
      .inline-check {
        flex-direction: row !important;
        align-items: center;
        gap: 0.45rem !important;
        cursor: pointer;
      }
      .stages-grid,
      .providers-grid {
        margin-top: 0.85rem;
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
        gap: 0.85rem;
      }
      .sub-card {
        padding: 0.95rem;
        border-radius: 11px;
        background: #020617;
        border: 1px solid rgba(148, 163, 184, 0.2);
        display: flex;
        flex-direction: column;
        gap: 0.6rem;
      }
      .sub-head,
      .provider-actions {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 0.5rem;
      }
      .two-col {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 0.5rem;
      }
      .btn-primary {
        padding: 0.5rem 1rem;
        border-radius: 8px;
        border: none;
        background: #2563eb;
        color: #fff;
        font-weight: 600;
        cursor: pointer;
      }
      .btn-secondary {
        padding: 0.48rem 0.85rem;
        border-radius: 8px;
        border: 1px solid rgba(148, 163, 184, 0.35);
        background: #1e293b;
        color: #f8fafc;
        cursor: pointer;
      }
      .btn-xs {
        padding: 0.28rem 0.6rem;
        border-radius: 6px;
        border: 1px solid rgba(148, 163, 184, 0.3);
        background: #1e293b;
        color: #cbd5e1;
        font-size: 0.78rem;
        cursor: pointer;
      }
      .masked {
        color: #38bdf8;
      }
      .status-banner {
        margin-top: 0.85rem;
        padding: 0.6rem 0.85rem;
        border-radius: 8px;
        background: rgba(16, 185, 129, 0.16);
        color: #6ee7b7;
      }
      .status-banner.error {
        background: rgba(239, 68, 68, 0.18);
        color: #fca5a5;
      }
      .test-badge {
        padding: 0.4rem 0.55rem;
        border-radius: 7px;
        font-size: 0.78rem;
        background: rgba(16, 185, 129, 0.18);
        color: #6ee7b7;
      }
      .test-badge.fail {
        background: rgba(239, 68, 68, 0.18);
        color: #fca5a5;
      }
    `,
  ],
})
export class SettingsComponent implements OnInit {
  private readonly apiClient = inject(ApiClientService);
  private readonly settingsService = inject(SettingsService);

  backendOrigin = this.apiClient.apiOrigin();
  allowFallback = false;

  readonly providers = signal<EditableProvider[]>([]);
  readonly stages = signal<StageModelAssignmentDto[]>([]);
  readonly providerNames = signal<string[]>([]);
  readonly catalogModels = signal<ModelCatalogEntryDto[]>([]);
  readonly testResults = signal<Record<string, ProviderTestResultDto>>({});
  readonly isSaving = signal(false);
  readonly statusMessage = signal<string | null>(null);
  readonly isError = signal(false);

  ngOnInit(): void {
    void this.loadSettings();
  }

  applyBackendOrigin(): void {
    this.apiClient.setApiOrigin(this.backendOrigin);
    this.backendOrigin = this.apiClient.apiOrigin();
    void this.loadSettings();
  }

  async loadSettings(): Promise<void> {
    this.statusMessage.set(null);
    this.isError.set(false);
    try {
      const dto = await firstValueFrom(this.settingsService.getAiSettings());
      this.allowFallback = dto.allowFallbackToSecondaryProvider;

      const providerList: EditableProvider[] = Object.values(dto.providers).map((p) => ({
        provider: p.provider,
        baseUrl: p.baseUrl,
        maskedApiKey: p.maskedApiKey,
        hasApiKey: p.hasApiKey,
        isEnabled: p.isEnabled,
        newApiKey: '',
        clearApiKey: false,
      }));
      this.providers.set(providerList);
      this.providerNames.set(providerList.map((p) => p.provider));

      const orderedStages = ORDERED_STAGES.map((stageKey) => dto.stages[stageKey]).filter(
        (s): s is StageModelAssignmentDto => Boolean(s)
      );
      this.stages.set(orderedStages.map((s) => ({ ...s })));
    } catch (err: unknown) {
      this.isError.set(true);
      this.statusMessage.set(err instanceof Error ? err.message : 'Ayarlar yüklenemedi.');
    }
  }

  applyPreset(preset: 'antigravity-flash' | 'gemini4-argon'): void {
    const updated = this.stages().map((s) => {
      if (s.stage === 'LiveLlm' || s.stage === 'StudioLlm' || s.stage === 'GlossaryQcLlm') {
        return {
          ...s,
          provider: 'antigravity',
          modelId:
            preset === 'antigravity-flash'
              ? 'gemini-3.8-flash-tiered'
              : s.stage === 'LiveLlm'
                ? 'gemini-3.8-flash-tiered'
                : 'gemini-4-argon-medium',
        };
      }
      return s;
    });
    this.stages.set(updated);
    this.isError.set(false);
    this.statusMessage.set('Ön-ayar uygulandı; kalıcı yapmak için Ayarları Kaydet butonuna basın.');
  }

  async fetchModels(provider: string): Promise<void> {
    try {
      const resp = await firstValueFrom(this.settingsService.getModels(provider));
      this.catalogModels.set(resp.models);
      this.isError.set(false);
      this.statusMessage.set(
        `${resp.provider}: ${resp.models.length} model yüklendi (${resp.probedLive ? 'Canlı /models' : 'Yerel Katalog'}).`
      );
    } catch (err: unknown) {
      this.isError.set(true);
      this.statusMessage.set(err instanceof Error ? err.message : 'Modeller listelenemedi.');
    }
  }

  async testProvider(p: EditableProvider): Promise<void> {
    try {
      const res = await firstValueFrom(
        this.settingsService.testProvider({
          provider: p.provider,
          baseUrl: p.baseUrl,
          apiKey: p.newApiKey.trim() ? p.newApiKey.trim() : null,
        })
      );
      this.testResults.update((prev) => ({ ...prev, [p.provider]: res }));
    } catch (err: unknown) {
      this.isError.set(true);
      this.statusMessage.set(err instanceof Error ? err.message : 'Bağlantı testi başarısız.');
    }
  }

  async saveAll(): Promise<void> {
    this.isSaving.set(true);
    this.statusMessage.set(null);
    this.isError.set(false);

    const providersMap: Record<string, ProviderEndpointUpdateDto> = {};
    for (const p of this.providers()) {
      providersMap[p.provider] = {
        provider: p.provider,
        baseUrl: p.baseUrl.trim(),
        apiKey: p.newApiKey.trim() ? p.newApiKey.trim() : null,
        clearApiKey: p.clearApiKey,
        isEnabled: p.isEnabled,
      };
    }

    const stagesMap: Partial<Record<PipelineStageType, StageModelAssignmentDto>> = {};
    for (const s of this.stages()) {
      stagesMap[s.stage] = { ...s };
    }

    try {
      await firstValueFrom(
        this.settingsService.updateAiSettings({
          allowFallbackToSecondaryProvider: this.allowFallback,
          providers: providersMap,
          stages: stagesMap,
        })
      );
      await this.loadSettings();
      this.statusMessage.set('6 aşamalı AI ve proxy ayarları şifreli olarak veritabanına kaydedildi.');
    } catch (err: unknown) {
      this.isError.set(true);
      this.statusMessage.set(err instanceof Error ? err.message : 'Ayarlar kaydedilemedi.');
    } finally {
      this.isSaving.set(false);
    }
  }
}
