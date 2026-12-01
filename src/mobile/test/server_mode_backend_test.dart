import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:wbtoon_mobile/core/backend/direct_mode_backend.dart';
import 'package:wbtoon_mobile/core/backend/server_mode_backend.dart';
import 'package:wbtoon_mobile/core/models/mobile_models.dart';
import 'package:wbtoon_mobile/core/state/mobile_providers.dart';
import 'package:wbtoon_mobile/core/storage/local_db.dart';

class _MockServerAdapter implements HttpClientAdapter {
  int translatePosts = 0;

  @override
  void close({bool force = false}) {}

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    if (options.path.endsWith('/health')) {
      return ResponseBody.fromString(
        jsonEncode({'status': 'ok', 'service': 'Wbtoon.Api'}),
        200,
        headers: {Headers.contentTypeHeader: [Headers.jsonContentType]},
      );
    }
    if (options.path.endsWith('/api/v1/translate/pages')) {
      translatePosts++;
      return ResponseBody.fromString(
        jsonEncode({
          'cacheHit': false,
          'modelUsed': 'gemini-4-argon-medium',
          'pages': [
            {
              'pageIndex': 0,
              'width': 320,
              'height': 640,
              'translatedStorageKey': 'series/test/p0.png',
              'textLayers': [
                {
                  'blockId': 'b0',
                  'bbox': [10, 20, 120, 40],
                  'sourceText': 'Sword Qi!',
                  'translatedText': 'Kılıç Qi!',
                  'fontSize': 20,
                  'textColorHex': '#141413',
                  'fontFamily': 'dialogue_sans',
                  'fontWeight': 'bold',
                },
              ],
            },
          ],
        }),
        200,
        headers: {Headers.contentTypeHeader: [Headers.jsonContentType]},
      );
    }
    return ResponseBody.fromBytes(Uint8List.fromList([137, 80, 78, 71]), 200);
  }
}

void main() {
  test('ServerModeBackend communicates with .NET API and decodes translated pages/layers', () async {
    final adapter = _MockServerAdapter();
    final dio = Dio()..httpClientAdapter = adapter;
    final backend = ServerModeBackend(dio: dio);
    final cfg = MobileAiConfig(mode: TranslationMode.server, serverBaseUrl: 'http://127.0.0.1:5301');

    expect(await backend.testConnection(cfg), isTrue);

    final result = await backend.translateChapterPages(
      config: cfg,
      seriesTitle: 'Mount Hua',
      chapterNumber: 10,
      sourceLang: 'en',
      targetLang: 'tr',
      pages: [MobilePageInput(pageIndex: 0, fileName: 'p0.png', bytes: Uint8List.fromList([1, 2, 3, 4]))],
    );

    expect(adapter.translatePosts, 1);
    expect(result.mode, TranslationMode.server);
    expect(result.pages.single.textLayers.single.translatedText, 'Kılıç Qi!');
  });

  test('Riverpod activeBackendProvider switches seamlessly between DirectMode and ServerMode', () {
    final db = LocalDb.openInMemory();
    final container = ProviderContainer(
      overrides: [localDbProvider.overrideWithValue(db)],
    );
    addTearDown(() {
      container.dispose();
      db.dispose();
    });

    expect(container.read(activeBackendProvider), isA<DirectModeBackend>());

    container.read(aiConfigProvider.notifier).setMode(TranslationMode.server);
    expect(container.read(activeBackendProvider), isA<ServerModeBackend>());

    container.read(aiConfigProvider.notifier).setMode(TranslationMode.direct);
    expect(container.read(activeBackendProvider), isA<DirectModeBackend>());
  });
}
