/// Standalone serverless Direct Mode translation pipeline ($0/month on-device).
library;

import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'package:crypto/crypto.dart';

import '../llm/direct_llm_client.dart';
import '../models/mobile_models.dart';
import '../storage/folder_storage.dart';
import '../storage/local_db.dart';
import '../vision/mobile_inpainter_typesetter.dart';
import '../vision/mobile_ocr_and_style.dart';
import 'translation_backend.dart';

class DirectModeBackend implements ITranslationBackend {
  DirectModeBackend({
    required this._db,
    required this._storage,
    MobileOcrEngine? ocrEngine,
    DirectLlmClient? llmClient,
    MobileInpainterAndTypesetter? renderer,
  })  : _ocr = ocrEngine ?? MlKitOcrEngine(),
        _llm = llmClient ?? DirectLlmClient(),
        _renderer = renderer ?? MobileInpainterAndTypesetter();

  final LocalDb _db;
  final FolderStorage _storage;
  final MobileOcrEngine _ocr;
  final DirectLlmClient _llm;
  final MobileInpainterAndTypesetter _renderer;

  @override
  TranslationMode get mode => TranslationMode.direct;

  @override
  Future<bool> testConnection(MobileAiConfig config) async {
    final stage = config.stages[MobileStageType.studioLlm] ??
        MobileAiConfig.defaultStages()[MobileStageType.studioLlm]!;
    return _llm.ping(stage);
  }

  @override
  Future<MobileChapterResult> translateChapterPages({
    required MobileAiConfig config,
    required String seriesTitle,
    required double chapterNumber,
    required String sourceLang,
    required String targetLang,
    required List<MobilePageInput> pages,
    void Function(double progress, String statusText)? onProgress,
  }) async {
    final sw = Stopwatch()..start();
    final traceId = 'mob-direct-${DateTime.now().microsecondsSinceEpoch}';
    final seriesId = _db.ensureSeries(seriesTitle, sourceLang: sourceLang, targetLang: targetLang);
    final llmStage = config.stages[MobileStageType.studioLlm] ??
        MobileAiConfig.defaultStages()[MobileStageType.studioLlm]!;

    final chapterHash = _computeChapterSha256(pages, sourceLang, targetLang);
    final cachedJson = _db.getCachedPayload(chapterHash);
    if (cachedJson != null) {
      final restored = _tryRestoreFromCache(
        cachedJson: cachedJson,
        pages: pages,
        seriesTitle: seriesTitle,
        chapterNumber: chapterNumber,
        elapsedMs: sw.elapsedMilliseconds,
      );
      if (restored != null) {
        _db.logStep(
          traceId: traceId,
          component: 'DirectModeBackend',
          method: 'translateChapterPages',
          message: 'Loaded translated chapter from local SHA-256 cache.',
          details: {'seriesTitle': seriesTitle, 'cacheHit': true},
        );
        onProgress?.call(1.0, 'Yerel SHA-256 önbellekten yüklendi.');
        return restored;
      }
    }

    onProgress?.call(0.15, 'Cihaz içi OCR ve stil analizi çalışıyor...');
    final pageOcrResults = <int, List<MobileOcrBlock>>{};
    final dialogueInputs = <DialogueInputItem>[];
    for (final page in pages) {
      final blocks = await _ocr.recognizePage(page.bytes, sourceLang: sourceLang);
      pageOcrResults[page.pageIndex] = blocks;
      for (final b in blocks) {
        dialogueInputs.add(DialogueInputItem(id: b.id, sourceText: b.text, sourceLang: b.lang));
      }
    }

    _db.logStep(
      traceId: traceId,
      component: 'DirectModeBackend',
      method: 'recognizeAll',
      message: 'On-device OCR detected ${dialogueInputs.length} text blocks.',
      details: {'pageCount': pages.length, 'blocks': dialogueInputs.length},
    );

    onProgress?.call(0.50, 'Sözlük enjeksiyonu ve LLM çevirisi yapılıyor...');
    final glossary = _db.listGlossary(seriesId);
    final llmRes = await _llm.translateBatch(
      setting: llmStage,
      seriesTitle: seriesTitle,
      targetLang: targetLang,
      inputs: dialogueInputs,
      glossary: glossary,
    );

    for (final cand in llmRes.glossaryCandidates) {
      _db.upsertGlossaryTerm(
        seriesId: seriesId,
        sourceTerm: cand.sourceTerm,
        targetTerm: cand.targetTerm,
        isLocked: false,
      );
    }
    final translatedLookup = {for (final b in llmRes.blocks) b.id: b};

    onProgress?.call(0.75, 'Balonlar temizleniyor ve Türkçe dizgi uygulanıyor...');
    final outPages = <MobilePageResult>[];
    final manifest = <Map<String, dynamic>>[];

    for (final page in pages) {
      final ocrBlocks = pageOcrResults[page.pageIndex] ?? const <MobileOcrBlock>[];
      final renderInputs = ocrBlocks.map((b) {
        final tr = translatedLookup[b.id];
        return MobileRenderBlockInput(
          ocrBlock: b,
          translatedText: tr?.translatedText ?? b.text,
          styleHint: tr?.styleHint ?? 'normal',
        );
      }).toList();

      final rendered = await _renderer.renderPage(sourceBytes: page.bytes, blocks: renderInputs);
      final relKey = '${_slug(seriesTitle)}/ch_${chapterNumber.toStringAsFixed(0)}/page_${page.pageIndex + 1}_tr.png';
      final uri = await _storage.savePageBytes(
        config: config,
        relativeKey: relKey,
        bytes: rendered.pngBytes,
      );

      outPages.add(
        MobilePageResult(
          pageIndex: page.pageIndex,
          width: rendered.width,
          height: rendered.height,
          originalBytes: page.bytes,
          translatedBytes: rendered.pngBytes,
          storageUri: uri,
          textLayers: rendered.layers,
        ),
      );
      manifest.add({
        'pageIndex': page.pageIndex,
        'width': rendered.width,
        'height': rendered.height,
        'storageUri': uri,
        'layers': rendered.layers.map((l) => l.toJson()).toList(),
      });
    }

    _db.saveChapterRecord(
      seriesId: seriesId,
      chapterNumber: chapterNumber,
      mode: mode.name,
      modelUsed: llmRes.modelUsed,
      pagesManifest: manifest,
    );
    _db.putCachedPayload(
      chapterHash,
      jsonEncode({'modelUsed': llmRes.modelUsed, 'pages': manifest}),
    );

    sw.stop();
    _db.logStep(
      traceId: traceId,
      component: 'DirectModeBackend',
      method: 'translateChapterPages',
      message: 'Completed Direct Mode translation.',
      details: {
        'seriesTitle': seriesTitle,
        'modelUsed': llmRes.modelUsed,
        'newGlossaryCandidates': llmRes.glossaryCandidates.length,
      },
      durationMs: sw.elapsedMilliseconds,
    );
    onProgress?.call(1.0, 'Tamamlandı (${sw.elapsedMilliseconds} ms).');

    return MobileChapterResult(
      seriesTitle: seriesTitle,
      chapterNumber: chapterNumber,
      mode: mode,
      cacheHit: false,
      modelUsed: llmRes.modelUsed,
      pages: outPages,
      elapsedMs: sw.elapsedMilliseconds,
    );
  }

  MobileChapterResult? _tryRestoreFromCache({
    required String cachedJson,
    required List<MobilePageInput> pages,
    required String seriesTitle,
    required double chapterNumber,
    required int elapsedMs,
  }) {
    try {
      final map = jsonDecode(cachedJson) as Map<String, dynamic>;
      final rawPages = map['pages'] as List<dynamic>? ?? const [];
      if (rawPages.length != pages.length) return null;
      final restoredPages = <MobilePageResult>[];
      for (var i = 0; i < rawPages.length; i++) {
        final item = rawPages[i] as Map<String, dynamic>;
        final uri = item['storageUri']?.toString() ?? '';
        if (!uri.startsWith('local://')) return null;
        final file = File(uri.replaceFirst('local://', ''));
        if (!file.existsSync()) return null;
        final trBytes = file.readAsBytesSync();
        restoredPages.add(
          MobilePageResult(
            pageIndex: i,
            width: (item['width'] as num?)?.toInt() ?? 1,
            height: (item['height'] as num?)?.toInt() ?? 1,
            originalBytes: pages[i].bytes,
            translatedBytes: trBytes,
            storageUri: uri,
            textLayers: const [],
          ),
        );
      }
      return MobileChapterResult(
        seriesTitle: seriesTitle,
        chapterNumber: chapterNumber,
        mode: TranslationMode.direct,
        cacheHit: true,
        modelUsed: map['modelUsed']?.toString() ?? 'LocalCache',
        pages: restoredPages,
        elapsedMs: elapsedMs,
      );
    } catch (_) {
      return null;
    }
  }

  static String _computeChapterSha256(List<MobilePageInput> pages, String src, String dst) {
    final builder = BytesBuilder(copy: false);
    builder.add(utf8.encode('$src->$dst|'));
    for (final p in pages) {
      builder.add(p.bytes);
    }
    return sha256.convert(builder.takeBytes()).toString();
  }

  static String _slug(String s) =>
      s.toLowerCase().replaceAll(RegExp(r'[^a-z0-9]+'), '_').replaceAll(RegExp(r'^_+|_+$'), '');
}
