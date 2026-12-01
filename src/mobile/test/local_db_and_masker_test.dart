import 'dart:io';
import 'dart:typed_data';
import 'package:flutter_test/flutter_test.dart';
import 'package:wbtoon_mobile/core/models/mobile_models.dart';
import 'package:wbtoon_mobile/core/storage/folder_storage.dart';
import 'package:wbtoon_mobile/core/storage/local_db.dart';
import 'package:wbtoon_mobile/core/storage/secret_masker.dart';

void main() {
  test('SecretMasker masks proxy, Gemini, and Bearer tokens completely', () {
    const raw =
        'Calling https://x.local apiKey=sk-ea6e0c519b12403784eb5cdf79ca2615 '
        'gemini=AIzaSyA1234567890abcdef and Authorization: Bearer secret_jwt_token_999';
    final masked = SecretMasker.maskText(raw);
    expect(masked.contains('ea6e0c519b'), isFalse);
    expect(masked.contains('AIzaSyA123456'), isFalse);
    expect(masked.contains('secret_jwt_token_999'), isFalse);
    expect(masked.contains('***MASKED***'), isTrue);
  });

  test('LocalDb opens SQLite WAL, persists glossary/logs, and masks secrets', () {
    final tmpDir = Directory.systemTemp.createTempSync('wbtoon_db_test_');
    try {
      final db = LocalDb.openFile('${tmpDir.path}/wbtoon_mobile.db');
      expect(db.journalMode().toLowerCase(), equals('wal'));

      final seriesId = db.ensureSeries('Return of Mount Hua', sourceLang: 'ko', targetLang: 'tr');
      db.upsertGlossaryTerm(
        seriesId: seriesId,
        sourceTerm: 'Mount Hua Sect',
        targetTerm: 'Hua Dağı Tarikatı',
        isLocked: true,
      );
      // Attempting unlocked overwrite should respect lock bit
      db.upsertGlossaryTerm(
        seriesId: seriesId,
        sourceTerm: 'Mount Hua Sect',
        targetTerm: 'Mount Hua Mezhebi',
        isLocked: false,
      );
      final terms = db.listGlossary(seriesId);
      expect(terms.length, equals(1));
      expect(terms.first.isLocked, isTrue);

      db.putCachedPayload('sha-demo', '{"ok":true}');
      expect(db.getCachedPayload('sha-demo'), equals('{"ok":true}'));

      db.logStep(
        traceId: 'tr-1',
        component: 'DirectLlmClient',
        method: 'translate',
        message: 'Failed with key sk-1234567890secretkey',
        details: {'apiKey': 'AIza1234567890secret'},
        durationMs: 42,
      );
      final logs = db.listRecentLogs();
      expect(logs.length, equals(1));
      expect(logs.first.message.contains('1234567890secretkey'), isFalse);
      expect(logs.first.detailsJson.contains('AIza1234567890secret'), isFalse);
      expect(logs.first.detailsJson.contains('***MASKED***'), isTrue);

      final exported = db.exportLogsJson();
      expect(exported.contains('DirectLlmClient'), isTrue);
      db.dispose();
    } finally {
      tmpDir.deleteSync(recursive: true);
    }
  });

  test('FolderStorage writes safely into app documents with path traversal stripped', () async {
    final tmpDir = Directory.systemTemp.createTempSync('wbtoon_store_test_');
    try {
      final storage = FolderStorage(baseDirProvider: () async => tmpDir);
      final cfg = MobileAiConfig(storageTarget: MobileStorageTarget.appDocuments);
      final uri = await storage.savePageBytes(
        config: cfg,
        relativeKey: '../../series/ch1/page_001.png',
        bytes: Uint8List.fromList([137, 80, 78, 71]),
      );
      expect(uri.startsWith('local://'), isTrue);
      final path = uri.replaceFirst('local://', '');
      expect(File(path).existsSync(), isTrue);
      expect(path.contains('..'), isFalse);
    } finally {
      tmpDir.deleteSync(recursive: true);
    }
  });
}
