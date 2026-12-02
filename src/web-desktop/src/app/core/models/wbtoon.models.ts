export type PipelineStageType =
  | 'Detect'
  | 'Ocr'
  | 'Inpaint'
  | 'LiveLlm'
  | 'StudioLlm'
  | 'GlossaryQcLlm';

export type TranslationQualityProfile = 'LiveSpeed' | 'StudioQuality';
export type StorageTargetType = 'LocalFolder' | 'GoogleDrive' | 'CloudR2Minio';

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
  fontWeight?: string;
  font_weight?: string;
  isItalic?: boolean;
  is_italic?: boolean;
  textColorHex?: string;
  text_color?: string;
  strokeColorHex?: string | null;
  stroke_color_hex?: string | null;
  stroke_color?: string | null;
  strokeWidth?: number;
  stroke_width?: number;
  gradientEndHex?: string | null;
  gradient_end_hex?: string | null;
  glowColorHex?: string | null;
  glow_color_hex?: string | null;
  rotationDeg?: number;
  rotation_deg?: number;
  containerType?: string;
  container_type?: string;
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
  fontWeight: string;
  isItalic: boolean;
  textColor: string;
  strokeColor: string;
  strokeWidth: number;
  gradientEndHex: string | null;
  glowColorHex: string | null;
  rotationDeg: number;
  containerType: string;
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

export interface LiveScreenTranslateRequestDto {
  imageBase64: string;
  sourceLang: string;
  targetLang: string;
  seriesTitle?: string | null;
  frameSignature?: number | null;
}

export interface LiveScreenTranslateResponseDto {
  traceId: string;
  cacheHit: boolean;
  frameSha256: string;
  width: number;
  height: number;
  layers: TextLayerItem[];
}

export interface BrowserImageCandidateDto {
  index: number;
  url: string;
  alt: string | null;
}

export interface BrowserLinkCandidateDto {
  text: string;
  url: string;
  isChapterLink: boolean;
}

export interface BrowserInspectResponseDto {
  requestedUrl: string;
  finalUrl: string;
  title: string;
  safetyBlocked: boolean;
  safetyReason: string | null;
  sanitizedHtml: string;
  images: BrowserImageCandidateDto[];
  links: BrowserLinkCandidateDto[];
}

export interface TranslateRemoteImagesRequestDto {
  pageUrl: string;
  imageUrls: string[];
  seriesTitle: string;
  chapterNumber: number;
  sourceLang: string;
  targetLang: string;
  profile: TranslationQualityProfile;
  jobId?: string;
  appendToChapter?: boolean;
  pageIndexOffset?: number;
}

export interface BrowserSessionOpenRequestDto {
  urlOrQuery: string;
  viewportWidth?: number;
  viewportHeight?: number;
  sessionId?: string | null;
}

export interface BrowserSessionInputDto {
  type: 'click' | 'wheel' | 'key' | 'back' | 'forward' | 'reload';
  x?: number;
  y?: number;
  deltaX?: number;
  deltaY?: number;
  button?: string;
  key?: string;
  text?: string;
}

export interface BrowserSessionStateDto {
  sessionId: string;
  currentUrl: string;
  title: string;
  viewportWidth: number;
  viewportHeight: number;
  liveEngineAvailable: boolean;
  safetyBlocked: boolean;
  safetyReason: string | null;
  frameBase64Jpeg: string | null;
  images: BrowserImageCandidateDto[];
  links: BrowserLinkCandidateDto[];
}

export interface TranslateBrowserSessionRequestDto {
  seriesTitle: string;
  chapterNumber: number;
  sourceLang: string;
  targetLang: string;
  profile: TranslationQualityProfile;
  selectedImageUrls?: string[];
  jobId?: string;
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

export interface SeriesDto {
  id: string;
  title: string;
  sourceLang: string;
  targetLang: string;
  sourceUrl: string | null;
  storageTarget: StorageTargetType;
  storageFolderRef: string | null;
  chapterCount: number;
  glossaryTermCount: number;
  createdAt: string;
}

export interface GlossaryTermDto {
  id: string;
  seriesId: string;
  sourceTerm: string;
  targetTerm: string;
  category: string;
  toneOrNotes: string | null;
  isLocked: boolean;
  hasEmbedding: boolean;
  updatedAt: string;
}

export interface UpsertGlossaryTermRequest {
  sourceTerm: string;
  targetTerm: string;
  category: string;
  toneOrNotes?: string | null;
  isLocked: boolean;
}

export interface TranslationJobDto {
  id: string;
  chapterId: string;
  seriesTitle: string;
  chapterNumber: number;
  traceId: string;
  status: string;
  profile: string;
  progressPercent: number;
  currentStageMessage: string | null;
  errorMessage: string | null;
  lastHeartbeatAt: string | null;
  retryCount: number;
  isPaused: boolean;
  createdAt: string;
  completedAt: string | null;
}

export interface DownloadQueueItemDto {
  id: string;
  seriesId: string | null;
  seriesTitle: string;
  chapterId: string;
  chapterNumber: number;
  sourceUrl: string | null;
  captureMode: string;
  status: string;
  retryCount: number;
  isPaused: boolean;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EnqueueChapterDownloadItem {
  seriesTitle: string;
  chapterNumber: number;
  sourceUrl?: string | null;
  captureMode?: string;
}

export function normalizeTextLayer(raw: TextLayerItem, index: number): NormalizedTextLayer {
  return {
    blockId: raw.blockId ?? raw.block_id ?? `block_${index}`,
    bbox: raw.bbox ?? [0, 0, 0, 0],
    sourceText: raw.sourceText ?? raw.source_text ?? '',
    translatedText: raw.translatedText ?? raw.translated_text ?? '',
    fontFamily: raw.fontFamily ?? raw.font_family ?? 'dialogue_sans',
    fontSize: raw.fontSize ?? raw.font_size ?? 18,
    fontWeight: raw.fontWeight ?? raw.font_weight ?? 'regular',
    isItalic: raw.isItalic ?? raw.is_italic ?? false,
    textColor: raw.textColorHex ?? raw.text_color ?? '#111111',
    strokeColor: raw.strokeColorHex ?? raw.stroke_color_hex ?? raw.stroke_color ?? '#FFFFFF',
    strokeWidth: raw.strokeWidth ?? raw.stroke_width ?? 0,
    gradientEndHex: raw.gradientEndHex ?? raw.gradient_end_hex ?? null,
    glowColorHex: raw.glowColorHex ?? raw.glow_color_hex ?? null,
    rotationDeg: raw.rotationDeg ?? raw.rotation_deg ?? 0,
    containerType: raw.containerType ?? raw.container_type ?? 'speech_bubble',
    inpaintTier: raw.inpaintTier ?? raw.inpaint_tier ?? 'solid_fill',
  };
}
