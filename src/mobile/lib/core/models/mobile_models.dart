/// Data contracts for Wbtoon Flutter mobile Direct Mode & Server Mode.
library;

import 'dart:convert';
import 'dart:typed_data';

enum TranslationMode { direct, server }

enum MobileStorageTarget { appDocuments, androidSafFolder, googleDriveFolder }

enum MobileStageType {
  detection,
  ocr,
  liveLlm,
  studioLlm,
  glossaryExtraction,
  inpainting,
}

enum MobileLlmProviderKind {
  geminiOfficial,
  antigravityProxy,
  openAiCompatible,
  deepSeek,
}

class StageModelSetting {
  const StageModelSetting({
    required this.stage,
    required this.provider,
    required this.modelId,
    required this.baseUrl,
    this.apiKey = '',
    this.temperature = 0.2,
    this.maxTokens = 4096,
  });

  final MobileStageType stage;
  final MobileLlmProviderKind provider;
  final String modelId;
  final String baseUrl;
  final String apiKey;
  final double temperature;
  final int maxTokens;

  StageModelSetting copyWith({
    MobileLlmProviderKind? provider,
    String? modelId,
    String? baseUrl,
    String? apiKey,
    double? temperature,
    int? maxTokens,
  }) {
    return StageModelSetting(
      stage: stage,
      provider: provider ?? this.provider,
      modelId: modelId ?? this.modelId,
      baseUrl: baseUrl ?? this.baseUrl,
      apiKey: apiKey ?? this.apiKey,
      temperature: temperature ?? this.temperature,
      maxTokens: maxTokens ?? this.maxTokens,
    );
  }

  Map<String, dynamic> toJson() => {
        'stage': stage.name,
        'provider': provider.name,
        'modelId': modelId,
        'baseUrl': baseUrl,
        'apiKey': apiKey,
        'temperature': temperature,
        'maxTokens': maxTokens,
      };

  factory StageModelSetting.fromJson(Map<String, dynamic> json) {
    return StageModelSetting(
      stage: MobileStageType.values.firstWhere(
        (e) => e.name == json['stage'],
        orElse: () => MobileStageType.studioLlm,
      ),
      provider: MobileLlmProviderKind.values.firstWhere(
        (e) => e.name == json['provider'],
        orElse: () => MobileLlmProviderKind.antigravityProxy,
      ),
      modelId: (json['modelId'] as String?) ?? 'gemini-3.8-flash-tiered',
      baseUrl: (json['baseUrl'] as String?) ?? 'http://127.0.0.1:8045/v1',
      apiKey: (json['apiKey'] as String?) ?? '',
      temperature: (json['temperature'] as num?)?.toDouble() ?? 0.2,
      maxTokens: (json['maxTokens'] as num?)?.toInt() ?? 4096,
    );
  }
}

class MobileAiConfig {
  MobileAiConfig({
    this.mode = TranslationMode.direct,
    this.serverBaseUrl = 'http://127.0.0.1:5301',
    this.storageTarget = MobileStorageTarget.appDocuments,
    this.safTreeUri,
    this.googleDriveFolderId,
    this.googleDriveAccessToken = '',
    Map<MobileStageType, StageModelSetting>? stages,
  }) : stages = stages ?? defaultStages();

  final TranslationMode mode;
  final String serverBaseUrl;
  final MobileStorageTarget storageTarget;
  final String? safTreeUri;
  final String? googleDriveFolderId;
  final String googleDriveAccessToken;
  final Map<MobileStageType, StageModelSetting> stages;

  static Map<MobileStageType, StageModelSetting> defaultStages() => {
        MobileStageType.detection: const StageModelSetting(
          stage: MobileStageType.detection,
          provider: MobileLlmProviderKind.antigravityProxy,
          modelId: 'mlkit-text-v2',
          baseUrl: 'on-device://mlkit',
        ),
        MobileStageType.ocr: const StageModelSetting(
          stage: MobileStageType.ocr,
          provider: MobileLlmProviderKind.antigravityProxy,
          modelId: 'mlkit-korean-latin-v2',
          baseUrl: 'on-device://mlkit',
        ),
        MobileStageType.liveLlm: const StageModelSetting(
          stage: MobileStageType.liveLlm,
          provider: MobileLlmProviderKind.antigravityProxy,
          modelId: 'gemini-3.8-flash-tiered',
          baseUrl: 'http://127.0.0.1:8045/v1',
        ),
        MobileStageType.studioLlm: const StageModelSetting(
          stage: MobileStageType.studioLlm,
          provider: MobileLlmProviderKind.antigravityProxy,
          modelId: 'gemini-3.8-flash-tiered',
          baseUrl: 'http://127.0.0.1:8045/v1',
        ),
        MobileStageType.glossaryExtraction: const StageModelSetting(
          stage: MobileStageType.glossaryExtraction,
          provider: MobileLlmProviderKind.antigravityProxy,
          modelId: 'gemini-3.5-flash-lite',
          baseUrl: 'http://127.0.0.1:8045/v1',
        ),
        MobileStageType.inpainting: const StageModelSetting(
          stage: MobileStageType.inpainting,
          provider: MobileLlmProviderKind.antigravityProxy,
          modelId: 'lama-int8-mobile',
          baseUrl: 'on-device://onnx',
        ),
      };

  MobileAiConfig copyWith({
    TranslationMode? mode,
    String? serverBaseUrl,
    MobileStorageTarget? storageTarget,
    String? safTreeUri,
    String? googleDriveFolderId,
    String? googleDriveAccessToken,
    Map<MobileStageType, StageModelSetting>? stages,
  }) {
    return MobileAiConfig(
      mode: mode ?? this.mode,
      serverBaseUrl: serverBaseUrl ?? this.serverBaseUrl,
      storageTarget: storageTarget ?? this.storageTarget,
      safTreeUri: safTreeUri ?? this.safTreeUri,
      googleDriveFolderId: googleDriveFolderId ?? this.googleDriveFolderId,
      googleDriveAccessToken:
          googleDriveAccessToken ?? this.googleDriveAccessToken,
      stages: stages ?? this.stages,
    );
  }

  String toJsonString() => jsonEncode({
        'mode': mode.name,
        'serverBaseUrl': serverBaseUrl,
        'storageTarget': storageTarget.name,
        'safTreeUri': safTreeUri,
        'googleDriveFolderId': googleDriveFolderId,
        'stages': stages.map((k, v) => MapEntry(k.name, v.toJson())),
      });
}

class MobilePageInput {
  const MobilePageInput({
    required this.pageIndex,
    required this.fileName,
    required this.bytes,
  });

  final int pageIndex;
  final String fileName;
  final Uint8List bytes;
}

class MobileTextStyle {
  const MobileTextStyle({
    this.containerType = 'speech_bubble',
    this.fgRgb = const [17, 17, 17],
    this.bgRgb = const [255, 255, 255],
    this.strokeRgb,
    this.strokeWidthPx = 0,
    this.fontWeight = 'regular',
    this.isItalic = false,
    this.archetype = 'dialogue_sans',
  });

  final String containerType;
  final List<int> fgRgb;
  final List<int> bgRgb;
  final List<int>? strokeRgb;
  final int strokeWidthPx;
  final String fontWeight;
  final bool isItalic;
  final String archetype;

  String get textColorHex => _rgbListToHex(fgRgb);
  String? get strokeColorHex =>
      strokeRgb == null ? null : _rgbListToHex(strokeRgb!);

  static String _rgbListToHex(List<int> rgb) {
    final r = rgb.isNotEmpty ? rgb[0].clamp(0, 255) : 17;
    final g = rgb.length > 1 ? rgb[1].clamp(0, 255) : 17;
    final b = rgb.length > 2 ? rgb[2].clamp(0, 255) : 17;
    return '#${r.toRadixString(16).padLeft(2, '0').toUpperCase()}'
        '${g.toRadixString(16).padLeft(2, '0').toUpperCase()}'
        '${b.toRadixString(16).padLeft(2, '0').toUpperCase()}';
  }
}

class MobileTextLayer {
  const MobileTextLayer({
    required this.blockId,
    required this.bbox,
    required this.sourceText,
    required this.translatedText,
    required this.fontSize,
    required this.textColorHex,
    required this.fontFamily,
    required this.fontWeight,
    this.strokeColorHex,
    this.strokeWidth = 0,
    this.containerType = 'speech_bubble',
    this.inpaintTier = 'solid_fill',
  });

  final String blockId;
  final List<int> bbox;
  final String sourceText;
  final String translatedText;
  final int fontSize;
  final String textColorHex;
  final String fontFamily;
  final String fontWeight;
  final String? strokeColorHex;
  final int strokeWidth;
  final String containerType;
  final String inpaintTier;

  Map<String, dynamic> toJson() => {
        'blockId': blockId,
        'bbox': bbox,
        'sourceText': sourceText,
        'translatedText': translatedText,
        'fontSize': fontSize,
        'textColorHex': textColorHex,
        'fontFamily': fontFamily,
        'fontWeight': fontWeight,
        'strokeColorHex': strokeColorHex,
        'strokeWidth': strokeWidth,
        'containerType': containerType,
        'inpaintTier': inpaintTier,
      };
}

class MobilePageResult {
  const MobilePageResult({
    required this.pageIndex,
    required this.width,
    required this.height,
    required this.originalBytes,
    required this.translatedBytes,
    required this.storageUri,
    required this.textLayers,
  });

  final int pageIndex;
  final int width;
  final int height;
  final Uint8List originalBytes;
  final Uint8List translatedBytes;
  final String storageUri;
  final List<MobileTextLayer> textLayers;
}

class MobileChapterResult {
  const MobileChapterResult({
    required this.seriesTitle,
    required this.chapterNumber,
    required this.mode,
    required this.cacheHit,
    required this.modelUsed,
    required this.pages,
    required this.elapsedMs,
  });

  final String seriesTitle;
  final double chapterNumber;
  final TranslationMode mode;
  final bool cacheHit;
  final String modelUsed;
  final List<MobilePageResult> pages;
  final int elapsedMs;
}

class LocalSeriesItem {
  const LocalSeriesItem({
    required this.id,
    required this.title,
    required this.sourceLang,
    required this.targetLang,
    required this.chapterCount,
    required this.updatedAtIso,
  });

  final int id;
  final String title;
  final String sourceLang;
  final String targetLang;
  final int chapterCount;
  final String updatedAtIso;
}

class LocalGlossaryTerm {
  const LocalGlossaryTerm({
    required this.id,
    required this.seriesId,
    required this.sourceTerm,
    required this.targetTerm,
    this.isLocked = false,
  });

  final int id;
  final int seriesId;
  final String sourceTerm;
  final String targetTerm;
  final bool isLocked;
}

class MobileDiagnosticLog {
  const MobileDiagnosticLog({
    required this.id,
    required this.traceId,
    required this.component,
    required this.method,
    required this.level,
    required this.message,
    required this.detailsJson,
    required this.durationMs,
    required this.createdAtIso,
  });

  final int id;
  final String traceId;
  final String component;
  final String method;
  final String level;
  final String message;
  final String detailsJson;
  final int durationMs;
  final String createdAtIso;

  Map<String, dynamic> toJson() => {
        'id': id,
        'traceId': traceId,
        'component': component,
        'method': method,
        'level': level,
        'message': message,
        'detailsJson': detailsJson,
        'durationMs': durationMs,
        'createdAtIso': createdAtIso,
      };
}
