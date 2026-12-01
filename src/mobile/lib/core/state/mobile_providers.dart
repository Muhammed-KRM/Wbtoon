/// Riverpod providers orchestrating Direct/Server translation state, glossary, and diagnostics.
library;

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../backend/direct_mode_backend.dart';
import '../backend/server_mode_backend.dart';
import '../backend/translation_backend.dart';
import '../models/mobile_models.dart';
import '../storage/folder_storage.dart';
import '../storage/local_db.dart';

final localDbProvider = Provider<LocalDb>((ref) {
  final db = LocalDb.openInMemory();
  ref.onDispose(db.dispose);
  return db;
});

final folderStorageProvider = Provider<FolderStorage>((_) => FolderStorage());

final aiConfigProvider = StateNotifierProvider<AiConfigNotifier, MobileAiConfig>((ref) {
  return AiConfigNotifier();
});

class AiConfigNotifier extends StateNotifier<MobileAiConfig> {
  AiConfigNotifier() : super(MobileAiConfig());

  void setMode(TranslationMode mode) => state = state.copyWith(mode: mode);

  void setServerUrl(String url) => state = state.copyWith(serverBaseUrl: url);

  void setStorageTarget(MobileStorageTarget target) => state = state.copyWith(storageTarget: target);

  void setSafUri(String uri) => state = state.copyWith(safTreeUri: uri);

  void setDriveConfig({String? folderId, String? accessToken}) {
    state = state.copyWith(
      googleDriveFolderId: folderId ?? state.googleDriveFolderId,
      googleDriveAccessToken: accessToken ?? state.googleDriveAccessToken,
    );
  }

  void updateStage(MobileStageType stage, StageModelSetting setting) {
    final next = Map<MobileStageType, StageModelSetting>.from(state.stages);
    next[stage] = setting;
    state = state.copyWith(stages: next);
  }

  void applyGemini4Preset(String? baseUrl, String? apiKey) {
    final url = (baseUrl != null && baseUrl.isNotEmpty) ? baseUrl : 'http://127.0.0.1:8045/v1';
    final next = Map<MobileStageType, StageModelSetting>.from(state.stages);
    next[MobileStageType.liveLlm] = next[MobileStageType.liveLlm]!.copyWith(
      modelId: 'gemini-3.8-flash-tiered',
      baseUrl: url,
      apiKey: apiKey,
    );
    next[MobileStageType.studioLlm] = next[MobileStageType.studioLlm]!.copyWith(
      modelId: 'gemini-4-argon-high',
      baseUrl: url,
      apiKey: apiKey,
    );
    next[MobileStageType.glossaryExtraction] = next[MobileStageType.glossaryExtraction]!.copyWith(
      modelId: 'gemini-3.5-flash-lite',
      baseUrl: url,
      apiKey: apiKey,
    );
    state = state.copyWith(stages: next);
  }
}

final activeBackendProvider = Provider<ITranslationBackend>((ref) {
  final cfg = ref.watch(aiConfigProvider);
  if (cfg.mode == TranslationMode.server) {
    return ServerModeBackend();
  }
  return DirectModeBackend(
    db: ref.watch(localDbProvider),
    storage: ref.watch(folderStorageProvider),
  );
});

class ReaderSessionState {
  const ReaderSessionState({
    this.isTranslating = false,
    this.progress = 0.0,
    this.statusText = 'Sayfa veya .cbz seçip tek dokunuşla çevir.',
    this.chapter,
    this.showOriginal = false,
    this.errorMessage,
  });

  final bool isTranslating;
  final double progress;
  final String statusText;
  final MobileChapterResult? chapter;
  final bool showOriginal;
  final String? errorMessage;

  ReaderSessionState copyWith({
    bool? isTranslating,
    double? progress,
    String? statusText,
    MobileChapterResult? chapter,
    bool? showOriginal,
    String? errorMessage,
  }) {
    return ReaderSessionState(
      isTranslating: isTranslating ?? this.isTranslating,
      progress: progress ?? this.progress,
      statusText: statusText ?? this.statusText,
      chapter: chapter ?? this.chapter,
      showOriginal: showOriginal ?? this.showOriginal,
      errorMessage: errorMessage,
    );
  }
}

final readerSessionProvider = StateNotifierProvider<ReaderSessionNotifier, ReaderSessionState>((ref) {
  return ReaderSessionNotifier(ref);
});

class ReaderSessionNotifier extends StateNotifier<ReaderSessionState> {
  ReaderSessionNotifier(this._ref) : super(const ReaderSessionState());

  final Ref _ref;

  void toggleOriginal(bool original) => state = state.copyWith(showOriginal: original);

  Future<void> translatePages({
    required String seriesTitle,
    required double chapterNumber,
    required String sourceLang,
    required String targetLang,
    required List<MobilePageInput> pages,
  }) async {
    if (pages.isEmpty) return;
    state = state.copyWith(
      isTranslating: true,
      progress: 0.05,
      statusText: 'Hazırlanıyor...',
      errorMessage: null,
    );
    try {
      final cfg = _ref.read(aiConfigProvider);
      final backend = _ref.read(activeBackendProvider);
      final result = await backend.translateChapterPages(
        config: cfg,
        seriesTitle: seriesTitle,
        chapterNumber: chapterNumber,
        sourceLang: sourceLang,
        targetLang: targetLang,
        pages: pages,
        onProgress: (p, txt) {
          state = state.copyWith(isTranslating: true, progress: p, statusText: txt);
        },
      );
      state = state.copyWith(
        isTranslating: false,
        progress: 1.0,
        statusText: '${result.pages.length} sayfa hazır (${result.elapsedMs} ms)',
        chapter: result,
      );
    } catch (ex, st) {
      _ref.read(localDbProvider).logException(ex, st, component: 'ReaderSessionNotifier', method: 'translatePages');
      state = state.copyWith(
        isTranslating: false,
        errorMessage: ex.toString(),
        statusText: 'Hata oluştu — Ayarlar > Teşhis Loglarına kaydedildi.',
      );
    }
  }
}
