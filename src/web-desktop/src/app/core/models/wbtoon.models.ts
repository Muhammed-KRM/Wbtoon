export type PipelineStageType =
  | 'Detect'
  | 'Ocr'
  | 'Inpaint'
  | 'LiveLlm'
  | 'StudioLlm'
  | 'GlossaryQcLlm';

export type TranslationQualityProfile = 'LiveSpeed' | 'StudioQuality';

export interface TextLayerItem {
  blockId?: string;
  block_id?: string;
  bbox: [number, number, number, number];
  sourceText?: string;
  source_text?: string;
  translatedText?: string;
  translated_text?: string;
  fontFamily?: string;
  font_family?: string;
  fontSize?: number;
  font_size?: number;
  textColorHex?: string;
  text_color?: string;
  strokeColorHex?: string;
  stroke_color?: string;
  inpaintTier?: string;
  inpaint_tier?: string;
}

export interface NormalizedTextLayer {
  blockId: string;
  bbox: [number, number, number, number];
  sourceText: string;
  translatedText: string;
  fontFamily: string;
  fontSize: number;
  textColor: string;
  strokeColor: string;
  inpaintTier: string;
}

export interface TranslatedPageResultDto {
  pageIndex: number;
  sha256: string;
  rawStorageKey: string;
  translatedStorageKey: string | null;
  textLayersJson: string | null;
  width: number;
  height: number;
}

export interface TranslatePagesResponseDto {
  jobId: string;
  traceId: string;
  seriesId: string;
  chapterId: string;
  cacheHit: boolean;
  status: string;
  modelUsed: string | null;
  pages: TranslatedPageResultDto[];
}

export interface ChapterSummaryDto {
  chapterId: string;
  seriesId: string;
  seriesTitle: string;
  chapterNumber: number;
  title: string;
  sourceLang: string;
  targetLang: string;
  status: string;
  totalPages: number;
  createdAt: string;
}

export interface ChapterDetailDto extends ChapterSummaryDto {
  pages: TranslatedPageResultDto[];
}

export interface ProviderEndpointDto {
  provider: string;
  baseUrl: string;
  maskedApiKey: string | null;
  hasApiKey: boolean;
  isEnabled: boolean;
}

export interface ProviderEndpointUpdateDto {
  provider: string;
  baseUrl: string;
  apiKey?: string | null;
  clearApiKey?: boolean;
  isEnabled: boolean;
}

export interface StageModelAssignmentDto {
  stage: PipelineStageType;
  provider: string;
  modelId: string;
  secondaryProvider?: string | null;
  secondaryModelId?: string | null;
  temperature?: number | null;
  maxTokens?: number | null;
}

export interface AiProviderSettingsResponseDto {
  allowFallbackToSecondaryProvider: boolean;
  providers: Record<string, ProviderEndpointDto>;
  stages: Record<PipelineStageType, StageModelAssignmentDto>;
  updatedAt: string;
}

export interface UpdateAiProviderSettingsRequest {
  allowFallbackToSecondaryProvider: boolean;
  providers: Record<string, ProviderEndpointUpdateDto>;
  stages: Partial<Record<PipelineStageType, StageModelAssignmentDto>>;
}

export interface ModelCatalogEntryDto {
  modelId: string;
  displayName: string;
  provider: string;
  category: string;
  isDefault: boolean;
  isLiveProbed: boolean;
}

export interface ProviderModelsResponseDto {
  provider: string;
  probedLive: boolean;
  probeWarning: string | null;
  models: ModelCatalogEntryDto[];
}

export interface ProviderTestRequestDto {
  provider: string;
  baseUrl?: string | null;
  apiKey?: string | null;
  modelId?: string | null;
}

export interface ProviderTestResultDto {
  provider: string;
  testedUrl: string;
  success: boolean;
  httpStatusCode: number;
  latencyMs: number;
  status: string;
  message: string | null;
}

export interface ExecutionTraceDto {
  traceId: string;
  correlationId: string;
  userId: string | null;
  clientPlatform: string;
  operationName: string;
  finalStatus: string;
  totalDurationMs: number;
  startedAt: string;
  endedAt: string | null;
}

export interface FunctionStepLogDto {
  id: number;
  traceId: string;
  sequenceNo: number;
  serviceName: string;
  className: string;
  methodName: string;
  inputArgsMaskedJson: string;
  localVarsSnapshotJson: string;
  returnSummaryJson: string;
  durationMs: number;
  vramUsedMb: number;
  status: string;
  loggedAt: string;
}

export interface PipelineStageTelemetryDto {
  id: number;
  traceId: string;
  jobId: string | null;
  pageIndex: number;
  stageName: string;
  modelUsed: string;
  bubbleCount: number;
  cacheHit: boolean;
  tokensIn: number;
  tokensOut: number;
  latencyMs: number;
  loggedAt: string;
}

export interface ExternalApiCallLogDto {
  id: number;
  traceId: string;
  providerName: string;
  endpointUrl: string;
  modelId: string;
  httpStatusCode: number;
  latencyMs: number;
  retryAttempt: number;
  errorSnippet: string | null;
  loggedAt: string;
}

export interface SystemExceptionLogDto {
  id: string;
  traceId: string;
  serviceName: string;
  className: string;
  methodName: string;
  exceptionType: string;
  message: string;
  stackTrace: string;
  innerExceptionJson: string | null;
  variablesAtCrashJson: string;
  environmentInfoJson: string;
  isResolved: boolean;
  createdAt: string;
}

export interface JobProgressEvent {
  jobId: string;
  stage: string;
  percent: number;
  message: string;
  receivedAt: string;
}

export function normalizeTextLayer(raw: TextLayerItem, index: number): NormalizedTextLayer {
  return {
    blockId: raw.blockId ?? raw.block_id ?? `block_${index}`,
    bbox: raw.bbox ?? [0, 0, 0, 0],
    sourceText: raw.sourceText ?? raw.source_text ?? '',
    translatedText: raw.translatedText ?? raw.translated_text ?? '',
    fontFamily: raw.fontFamily ?? raw.font_family ?? 'Comic Sans',
    fontSize: raw.fontSize ?? raw.font_size ?? 18,
    textColor: raw.textColorHex ?? raw.text_color ?? '#111111',
    strokeColor: raw.strokeColorHex ?? raw.stroke_color ?? '#FFFFFF',
    inpaintTier: raw.inpaintTier ?? raw.inpaint_tier ?? 'SolidFill',
  };
}
