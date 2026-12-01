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
    <div class="wb-dock-stack">
      <div class="wb-pane-header">
        <div>
          <h2><i class="ri-equalizer-line"></i> 6 AŞAMALI AI MODEL &amp; PROXY AYARLARI</h2>
          <p class="wb-sub">Masaüstü İstasyon: Antigravity Proxy / Gemini / OpenAI / Ollama uçları ve şifreli anahtarlar.</p>
        </div>
        <div class="preset-row">
          <button type="button" class="wb-btn-secondary" (click)="applyPreset('antigravity-flash')" data-tip="Tüm LLM aşamalarını Gemini 3.8 Flash Tiered yapar">
            <i class="ri-flashlight-line"></i> Gemini 3.8 Flash
          </button>
          <button type="button" class="wb-btn-secondary" (click)="applyPreset('gemini4-argon')" data-tip="Stüdyo & Sözlük aşamalarını Gemini 4 Argon yapar">
            <i class="ri-cpu-line"></i> Gemini 4 Argon
          </button>
          <button type="button" class="wb-btn-primary" [disabled]="isSaving()" (click)="saveAll()">
            <i class="ri-save-3-line"></i> {{ isSaving() ? 'Kaydediliyor...' : 'Ayarları Kaydet' }}
          </button>
        </div>
      </div>

      <section class="wb-pane">
        <div class="origin-box">
          <label class="wb-field">
            <span>Backend API Adresi (.NET 10)</span>
            <input type="url" [(ngModel)]="backendOrigin" placeholder="http://localhost:5301" />
          </label>
          <button type="button" class="wb-btn-secondary" (click)="applyBackendOrigin()">
            <i class="ri-check-line"></i> Adresi Uygula
          </button>

          <label class="switch-label">
            <input type="checkbox" [(ngModel)]="allowFallback" />
            <span>Birincil sağlayıcı düşerse ikincil modele otomatik geç (Fallback kilidi)</span>
          </label>
        </div>

        @if (statusMessage(); as msg) {
          <div class="wb-banner" [class.error]="isError()" style="margin-top: 0.75rem">{{ msg }}</div>
        }
      </section>

      <div class="wb-pane-header">
        <h3><i class="ri-node-tree"></i> 6 AŞAMALI PİPELİNE MODEL ATAMALARI</h3>
      </div>
      <section class="wb-pane">
        <div class="dock-grid-3">
          @for (stage of stages(); track stage.stage) {
            <div class="grid-cell">
              <div class="cell-head">
                <strong>{{ stage.stage }}</strong>
                <button type="button" class="wb-btn-secondary" (click)="fetchModels(stage.provider)" data-tip="Sağlayıcıdan canlı /models listesini çek">
                  <i class="ri-download-cloud-line"></i> /models
                </button>
              </div>
              <label class="wb-field">
                <span>Sağlayıcı</span>
                <select [(ngModel)]="stage.provider">
                  @for (p of providerNames(); track p) {
                    <option [value]="p">{{ p }}</option>
                  }
                </select>
              </label>
              <label class="wb-field">
                <span>Model ID</span>
                <input type="text" [(ngModel)]="stage.modelId" list="wbtoon-model-suggestions" placeholder="Model ID" />
              </label>
              <div class="two-col">
                <label class="wb-field">
                  <span>Temp</span>
                  <input type="number" step="0.1" min="0" max="2" [(ngModel)]="stage.temperature" />
                </label>
                <label class="wb-field">
                  <span>Max Token</span>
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

      <div class="wb-pane-header">
        <h3><i class="ri-key-2-line"></i> SAĞLAYICI UÇLARI, ŞİFRELİ API ANAHTARLARI &amp; TEST</h3>
      </div>
      <section class="wb-pane">
        <div class="dock-grid-3">
          @for (p of providers(); track p.provider) {
            <div class="grid-cell">
              <div class="cell-head">
                <strong>{{ p.provider }}</strong>
                <label class="switch-label">
                  <input type="checkbox" [(ngModel)]="p.isEnabled" />
                  <span>Aktif</span>
                </label>
              </div>
              <label class="wb-field">
                <span>Base URL</span>
                <input type="url" [(ngModel)]="p.baseUrl" />
              </label>
              <label class="wb-field">
                <span>
                  API Anahtarı
                  @if (p.maskedApiKey) {
                    <small class="wb-tag">{{ p.maskedApiKey }}</small>
                  }
                </span>
                <input type="password" [(ngModel)]="p.newApiKey" placeholder="Mevcut şifreli anahtar korunur" />
              </label>
              <div class="cell-head">
                <button type="button" class="wb-btn-secondary" (click)="testProvider(p)" data-tip="Canlı HTTP bağlantı testi">
                  <i class="ri-plug-line"></i> Test Et
                </button>
                <button type="button" class="wb-btn-secondary" (click)="fetchModels(p.provider)" data-tip="Mevcut modelleri getir">
                  <i class="ri-list-unordered"></i> Modeller
                </button>
              </div>
              @if (testResults()[p.provider]; as tr) {
                <div class="wb-banner" [class.error]="!tr.success">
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
      .preset-row, .origin-box { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 0.65rem; }
      .switch-label { display: inline-flex; align-items: center; gap: 0.4rem; font-size: 0.82rem; font-weight: 700; cursor: pointer; }
      .dock-grid-3 { display: grid; grid-template-columns: repeat(auto-fill, minmax(290px, 1fr)); border-top: 2px solid var(--wb-border); border-left: 2px solid var(--wb-border); }
      .grid-cell { padding: 0.85rem; background: var(--wb-elevated-60); border-right: 2px solid var(--wb-border); border-bottom: 2px solid var(--wb-border); display: flex; flex-direction: column; gap: 0.55rem; }
      .cell-head { display: flex; justify-content: space-between; align-items: center; gap: 0.5rem; }
      .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; }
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
    for (const s of this.stages()) stagesMap[s.stage] = { ...s };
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
