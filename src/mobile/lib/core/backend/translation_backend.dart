/// Unified translation backend contract decoupling UI from Direct ($0) and Server modes.
library;

import '../models/mobile_models.dart';

abstract interface class ITranslationBackend {
  TranslationMode get mode;

  Future<bool> testConnection(MobileAiConfig config);

  Future<MobileChapterResult> translateChapterPages({
    required MobileAiConfig config,
    required String seriesTitle,
    required double chapterNumber,
    required String sourceLang,
    required String targetLang,
    required List<MobilePageInput> pages,
    void Function(double progress, String statusText)? onProgress,
  });
}
