export interface ExtensionSettings {
  apiBaseUrl: string;
  webAppUrl: string;
  sourceLang: 'en' | 'ko' | 'ja' | 'auto';
  targetLang: string;
  profile: 'LiveSpeed' | 'StudioQuality';
  seriesTitle: string;
  chapterNumber: number;
}

export const DEFAULT_EXTENSION_SETTINGS: ExtensionSettings = {
  apiBaseUrl: 'http://127.0.0.1:5301',
  webAppUrl: 'http://127.0.0.1:4400',
  sourceLang: 'en',
  targetLang: 'tr',
  profile: 'StudioQuality',
  seriesTitle: '',
  chapterNumber: 1,
};

export interface TranslateChunkRequestMessage {
  type: 'WBTOON_TRANSLATE_CHUNK';
  apiBaseUrl: string;
  pageUrl: string;
  imageUrls: string[];
  seriesTitle: string;
  chapterNumber: number;
  sourceLang: string;
  targetLang: string;
  profile: string;
}

export interface TranslatedStripPayload {
  originalUrl: string;
  translatedDataUrl: string | null;
  translatedStorageKey: string | null;
  width: number;
  height: number;
}

export interface TranslateChunkResponseMessage {
  ok: boolean;
  chapterId?: string;
  strips?: TranslatedStripPayload[];
  error?: string;
}

export interface HealthCheckRequestMessage {
  type: 'WBTOON_CHECK_HEALTH';
  apiBaseUrl: string;
}

export interface HealthCheckResponseMessage {
  ok: boolean;
  service?: string;
  error?: string;
}

export interface ContentCommandMessage {
  type: 'WBTOON_START_TRANSLATE' | 'WBTOON_TOGGLE_MODE' | 'WBTOON_GET_STATUS';
  settings?: Partial<ExtensionSettings>;
}

export interface ContentStatusResponse {
  ok: boolean;
  state: 'idle' | 'translating' | 'ready' | 'blocked' | 'error';
  totalPages: number;
  translatedPages: number;
  showingTranslated: boolean;
  chapterId: string | null;
  message: string;
}
