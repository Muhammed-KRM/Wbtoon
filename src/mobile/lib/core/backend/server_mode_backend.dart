/// Server Mode translation backend communicating with .NET 10 Wbtoon.Api (USB adb reverse or VPS).
library;

import 'dart:typed_data';
import 'package:dio/dio.dart';

import '../models/mobile_models.dart';
import 'translation_backend.dart';

class ServerModeBackend implements ITranslationBackend {
  ServerModeBackend({Dio? dio})
      : _dio = dio ??
            Dio(BaseOptions(
              connectTimeout: const Duration(seconds: 15),
              receiveTimeout: const Duration(seconds: 90),
            ));

  final Dio _dio;

  @override
  TranslationMode get mode => TranslationMode.server;

  @override
  Future<bool> testConnection(MobileAiConfig config) async {
    final clean = config.serverBaseUrl.replaceAll(RegExp(r'/+$'), '');
    final resp = await _dio.get<dynamic>('$clean/health');
    return resp.statusCode != null && resp.statusCode! >= 200 && resp.statusCode! < 300;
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
    final clean = config.serverBaseUrl.replaceAll(RegExp(r'/+$'), '');
    onProgress?.call(0.2, '.NET 10 sunucusuna gönderiliyor ($clean)...');

    final formData = FormData.fromMap({
      'seriesTitle': seriesTitle,
      'chapterNumber': chapterNumber.toString(),
      'sourceLang': sourceLang,
      'targetLang': targetLang,
      'profile': 'StudioQuality',
      'files': [
        for (final p in pages) MultipartFile.fromBytes(p.bytes, filename: p.fileName),
      ],
    });

    final resp = await _dio.post<Map<String, dynamic>>(
      '$clean/api/v1/translate/pages',
      data: formData,
    );
    final body = resp.data ?? const <String, dynamic>{};
    final rawPages = body['pages'] as List<dynamic>? ?? const [];
    final outPages = <MobilePageResult>[];

    onProgress?.call(0.8, 'Çevrilen sayfalar indiriliyor...');
    for (var i = 0; i < rawPages.length; i++) {
      final item = rawPages[i] as Map<String, dynamic>;
      final storageKey = item['translatedStorageKey']?.toString() ?? '';
      final imgResp = await _dio.get<List<int>>(
        '$clean/api/v1/translate/storage/${Uri.encodeComponent(storageKey)}',
        options: Options(responseType: ResponseType.bytes),
      );
      final rawLayers = item['textLayers'] as List<dynamic>? ?? const [];
      final layers = rawLayers.map((raw) {
        final l = raw as Map<String, dynamic>;
        return MobileTextLayer(
          blockId: l['blockId']?.toString() ?? '',
          bbox: (l['bbox'] as List<dynamic>? ?? const []).map((n) => (n as num).toInt()).toList(),
          sourceText: l['sourceText']?.toString() ?? '',
          translatedText: l['translatedText']?.toString() ?? '',
          fontSize: (l['fontSize'] as num?)?.toInt() ?? 16,
          textColorHex: l['textColorHex']?.toString() ?? '#111111',
          fontFamily: l['fontFamily']?.toString() ?? 'dialogue_sans',
          fontWeight: l['fontWeight']?.toString() ?? 'regular',
          strokeColorHex: l['strokeColorHex']?.toString(),
          strokeWidth: (l['strokeWidth'] as num?)?.toInt() ?? 0,
          containerType: l['containerType']?.toString() ?? 'speech_bubble',
          inpaintTier: l['inpaintTier']?.toString() ?? 'solid_fill',
        );
      }).toList();

      outPages.add(
        MobilePageResult(
          pageIndex: i,
          width: (item['width'] as num?)?.toInt() ?? 1,
          height: (item['height'] as num?)?.toInt() ?? 1,
          originalBytes: i < pages.length ? pages[i].bytes : Uint8List(0),
          translatedBytes: Uint8List.fromList(imgResp.data ?? const <int>[]),
          storageUri: storageKey,
          textLayers: layers,
        ),
      );
    }

    sw.stop();
    onProgress?.call(1.0, 'Sunucu çevirisi tamamlandı.');
    return MobileChapterResult(
      seriesTitle: seriesTitle,
      chapterNumber: chapterNumber,
      mode: TranslationMode.server,
      cacheHit: (body['cacheHit'] as bool?) ?? false,
      modelUsed: body['modelUsed']?.toString() ?? 'ServerPipeline',
      pages: outPages,
      elapsedMs: sw.elapsedMilliseconds,
    );
  }
}
