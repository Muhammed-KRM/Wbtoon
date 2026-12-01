import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'package:archive/archive.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;
import 'package:wbtoon_mobile/core/backend/direct_mode_backend.dart';
import 'package:wbtoon_mobile/core/llm/direct_llm_client.dart';
import 'package:wbtoon_mobile/core/models/mobile_models.dart';
import 'package:wbtoon_mobile/core/storage/cbz_archive_loader.dart';
import 'package:wbtoon_mobile/core/storage/folder_storage.dart';
import 'package:wbtoon_mobile/core/storage/local_db.dart';
import 'package:wbtoon_mobile/core/vision/mobile_ocr_and_style.dart';

class _FakeOcrEngine implements MobileOcrEngine {
  @override
  Future<List<MobileOcrBlock>> recognizePage(Uint8List pageBytes, {required String sourceLang}) async {
    final decoded = img.decodeImage(pageBytes)!;
    // Simulate filtering an asurascans watermark + keeping 1 solid speech bubble
    final wmBlocked = WatermarkGuard.isWatermarkOrUrl(
      'ASURASCANS.COM',
      bbox: [20, 440, 180, 24],
      imgHeight: decoded.height,
    );
    expect(wmBlocked, isTrue);

    final analyzed = MobileStyleAnalyzer.analyzePatch(decoded, [60, 50, 280, 90]);
    return [
      MobileOcrBlock(
        id: 'mob_tb0',
        bbox: [60, 50, 280, 90],
        text: 'Mount Hua Sect returns!',
        lang: sourceLang,
        isSolidBubble: analyzed.isSolid,
        bgRgb: analyzed.bgRgb,
        bgVariance: analyzed.variance,
        style: analyzed.style,
      ),
    ];
  }
}

class _FakeHttpAdapter implements HttpClientAdapter {
  int callCount = 0;

  @override
  void close({bool force = false}) {}

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    callCount++;
    final body = jsonEncode({
      'choices': [
        {
          'message': {
            'content': '<think>internal reasoning</think>```json\n'
                '{"blocks":[{"id":"mob_tb0","translatedText":"Tarikatımız geri döndü!","styleHint":"shout"}],'
                '"glossaryCandidates":[{"sourceTerm":"Chung Myung","targetTerm":"Chung Myung"}]}```'
          }
        }
      ]
    });
    return ResponseBody.fromString(
      body,
      200,
      headers: {Headers.contentTypeHeader: [Headers.jsonContentType]},
    );
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('DirectModeBackend completes serverless translation with <think> strip, glossary guard & SHA cache', () async {
    final tmpDir = Directory.systemTemp.createTempSync('wbtoon_direct_e2e_');
    final db = LocalDb.openInMemory();
    try {
      final sid = db.ensureSeries('Mount Hua', sourceLang: 'en', targetLang: 'tr');
      db.upsertGlossaryTerm(
        seriesId: sid,
        sourceTerm: 'Mount Hua Sect',
        targetTerm: 'Hua Dağı Tarikatı',
        isLocked: true,
      );

      // Build synthetic 400x480 webtoon page with white solid speech bubble & colored bottom bar
      final canvas = img.Image(width: 400, height: 480);
      img.fill(canvas, color: img.ColorRgb8(28, 34, 48));
      img.fillRect(canvas, x1: 45, y1: 40, x2: 355, y2: 150, color: img.ColorRgb8(255, 255, 255));
      // Simulate black text strokes inside bubble
      img.fillRect(canvas, x1: 90, y1: 75, x2: 290, y2: 86, color: img.ColorRgb8(20, 20, 20));
      final pagePng = Uint8List.fromList(img.encodePng(canvas));

      final dio = Dio()..httpClientAdapter = _FakeHttpAdapter();
      final backend = DirectModeBackend(
        db: db,
        storage: FolderStorage(baseDirProvider: () async => tmpDir),
        ocrEngine: _FakeOcrEngine(),
        llmClient: DirectLlmClient(dio: dio),
      );
      final cfg = MobileAiConfig(mode: TranslationMode.direct);

      final res1 = await backend.translateChapterPages(
        config: cfg,
        seriesTitle: 'Mount Hua',
        chapterNumber: 1,
        sourceLang: 'en',
        targetLang: 'tr',
        pages: [MobilePageInput(pageIndex: 0, fileName: '001.png', bytes: pagePng)],
      );

      expect(res1.cacheHit, isFalse);
      expect(res1.pages.length, equals(1));
      expect(res1.pages.first.translatedBytes.length, greaterThan(500));
      expect(res1.pages.first.textLayers.length, equals(1));
      // Locked glossary guard enforced because fake LLM omitted "Hua Dağı Tarikatı"
      expect(res1.pages.first.textLayers.first.translatedText.contains('Hua Dağı Tarikatı'), isTrue);
      expect(db.listGlossary(sid).any((g) => g.sourceTerm == 'Chung Myung'), isTrue);
      expect(db.listRecentLogs().isNotEmpty, isTrue);

      // Second call hits SHA-256 local cache without calling LLM again
      final res2 = await backend.translateChapterPages(
        config: cfg,
        seriesTitle: 'Mount Hua',
        chapterNumber: 1,
        sourceLang: 'en',
        targetLang: 'tr',
        pages: [MobilePageInput(pageIndex: 0, fileName: '001.png', bytes: pagePng)],
      );
      expect(res2.cacheHit, isTrue);
      expect((dio.httpClientAdapter as _FakeHttpAdapter).callCount, equals(1));
    } finally {
      db.dispose();
      tmpDir.deleteSync(recursive: true);
    }
  });

  test('CbzArchiveLoader extracts image pages sorted alphabetically by filename', () {
    final archive = Archive()
      ..addFile(ArchiveFile('02_page.png', 3, [1, 2, 3]))
      ..addFile(ArchiveFile('01_page.jpg', 3, [4, 5, 6]))
      ..addFile(ArchiveFile('ComicInfo.xml', 4, [60, 120, 62, 10]));
    final zipBytes = Uint8List.fromList(ZipEncoder().encode(archive));
    final pages = CbzArchiveLoader.fromCbzBytes(zipBytes);
    expect(pages.length, equals(2));
    expect(pages[0].fileName, equals('01_page.jpg'));
    expect(pages[1].fileName, equals('02_page.png'));
  });
}
