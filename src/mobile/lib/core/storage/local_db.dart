/// SQLite WAL local persistence for offline series, glossary, SHA-256 cache, and diagnostic logs.
library;

import 'dart:convert';
import 'package:sqlite3/sqlite3.dart';

import '../models/mobile_models.dart';
import 'secret_masker.dart';

class LocalDb {
  LocalDb._(this._db, {required this.isPersistent});

  final Database _db;
  final bool isPersistent;

  static LocalDb openFile(String path) {
    final db = sqlite3.open(path);
    db.execute('PRAGMA journal_mode=WAL;');
    db.execute('PRAGMA synchronous=NORMAL;');
    db.execute('PRAGMA foreign_keys=ON;');
    final instance = LocalDb._(db, isPersistent: true);
    instance._initSchema();
    return instance;
  }

  static LocalDb openInMemory() {
    final db = sqlite3.openInMemory();
    db.execute('PRAGMA foreign_keys=ON;');
    final instance = LocalDb._(db, isPersistent: false);
    instance._initSchema();
    return instance;
  }

  void _initSchema() {
    _db.execute('''
      CREATE TABLE IF NOT EXISTS local_series (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL UNIQUE,
        source_lang TEXT NOT NULL DEFAULT 'ko',
        target_lang TEXT NOT NULL DEFAULT 'tr',
        updated_at_iso TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS local_chapters (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        series_id INTEGER NOT NULL REFERENCES local_series(id) ON DELETE CASCADE,
        chapter_number REAL NOT NULL,
        mode TEXT NOT NULL,
        model_used TEXT NOT NULL,
        page_count INTEGER NOT NULL,
        pages_manifest_json TEXT NOT NULL,
        created_at_iso TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS local_glossary_terms (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        series_id INTEGER NOT NULL REFERENCES local_series(id) ON DELETE CASCADE,
        source_term TEXT NOT NULL,
        target_term TEXT NOT NULL,
        is_locked INTEGER NOT NULL DEFAULT 0,
        UNIQUE(series_id, source_term)
      );

      CREATE TABLE IF NOT EXISTS local_image_cache (
        cache_key TEXT PRIMARY KEY,
        payload_json TEXT NOT NULL,
        last_hit_iso TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS local_diagnostic_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        trace_id TEXT NOT NULL,
        component TEXT NOT NULL,
        method TEXT NOT NULL,
        level TEXT NOT NULL,
        message TEXT NOT NULL,
        details_json TEXT NOT NULL,
        duration_ms INTEGER NOT NULL DEFAULT 0,
        created_at_iso TEXT NOT NULL
      );
    ''');
  }

  String journalMode() {
    final res = _db.select('PRAGMA journal_mode;');
    if (res.isEmpty) return '';
    return res.first.values.first?.toString() ?? '';
  }

  int ensureSeries(String title, {String sourceLang = 'ko', String targetLang = 'tr'}) {
    final now = DateTime.now().toUtc().toIso8601String();
    final existing = _db.select(
      'SELECT id FROM local_series WHERE title = ? LIMIT 1;',
      [title.trim()],
    );
    if (existing.isNotEmpty) {
      final id = existing.first['id'] as int;
      _db.execute('UPDATE local_series SET updated_at_iso = ? WHERE id = ?;', [now, id]);
      return id;
    }
    _db.execute(
      'INSERT INTO local_series (title, source_lang, target_lang, updated_at_iso) VALUES (?, ?, ?, ?);',
      [title.trim(), sourceLang, targetLang, now],
    );
    return _db.lastInsertRowId;
  }

  List<LocalSeriesItem> listSeries() {
    final rows = _db.select('''
      SELECT s.id, s.title, s.source_lang, s.target_lang, s.updated_at_iso,
             (SELECT COUNT(*) FROM local_chapters c WHERE c.series_id = s.id) AS chap_count
      FROM local_series s
      ORDER BY s.updated_at_iso DESC;
    ''');
    return rows
        .map(
          (r) => LocalSeriesItem(
            id: r['id'] as int,
            title: r['title'] as String,
            sourceLang: r['source_lang'] as String,
            targetLang: r['target_lang'] as String,
            chapterCount: r['chap_count'] as int,
            updatedAtIso: r['updated_at_iso'] as String,
          ),
        )
        .toList();
  }

  void saveChapterRecord({
    required int seriesId,
    required double chapterNumber,
    required String mode,
    required String modelUsed,
    required List<Map<String, dynamic>> pagesManifest,
  }) {
    final now = DateTime.now().toUtc().toIso8601String();
    _db.execute(
      '''INSERT INTO local_chapters
         (series_id, chapter_number, mode, model_used, page_count, pages_manifest_json, created_at_iso)
         VALUES (?, ?, ?, ?, ?, ?, ?);''',
      [
        seriesId,
        chapterNumber,
        mode,
        modelUsed,
        pagesManifest.length,
        jsonEncode(pagesManifest),
        now,
      ],
    );
  }

  void upsertGlossaryTerm({
    required int seriesId,
    required String sourceTerm,
    required String targetTerm,
    required bool isLocked,
  }) {
    _db.execute(
      '''INSERT INTO local_glossary_terms (series_id, source_term, target_term, is_locked)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(series_id, source_term) DO UPDATE SET
           target_term = excluded.target_term,
           is_locked = CASE
             WHEN local_glossary_terms.is_locked = 1 THEN 1
             ELSE excluded.is_locked
           END;''',
      [seriesId, sourceTerm.trim(), targetTerm.trim(), isLocked ? 1 : 0],
    );
  }

  void setGlossaryLock(int termId, bool isLocked) {
    _db.execute(
      'UPDATE local_glossary_terms SET is_locked = ? WHERE id = ?;',
      [isLocked ? 1 : 0, termId],
    );
  }

  List<LocalGlossaryTerm> listGlossary(int seriesId) {
    final rows = _db.select(
      'SELECT id, series_id, source_term, target_term, is_locked FROM local_glossary_terms WHERE series_id = ? ORDER BY is_locked DESC, source_term ASC;',
      [seriesId],
    );
    return rows
        .map(
          (r) => LocalGlossaryTerm(
            id: r['id'] as int,
            seriesId: r['series_id'] as int,
            sourceTerm: r['source_term'] as String,
            targetTerm: r['target_term'] as String,
            isLocked: (r['is_locked'] as int) == 1,
          ),
        )
        .toList();
  }

  String? getCachedPayload(String cacheKey) {
    final rows = _db.select(
      'SELECT payload_json FROM local_image_cache WHERE cache_key = ? LIMIT 1;',
      [cacheKey],
    );
    if (rows.isEmpty) return null;
    _db.execute(
      'UPDATE local_image_cache SET last_hit_iso = ? WHERE cache_key = ?;',
      [DateTime.now().toUtc().toIso8601String(), cacheKey],
    );
    return rows.first['payload_json'] as String;
  }

  void putCachedPayload(String cacheKey, String payloadJson) {
    _db.execute(
      '''INSERT INTO local_image_cache (cache_key, payload_json, last_hit_iso)
         VALUES (?, ?, ?)
         ON CONFLICT(cache_key) DO UPDATE SET
           payload_json = excluded.payload_json,
           last_hit_iso = excluded.last_hit_iso;''',
      [cacheKey, payloadJson, DateTime.now().toUtc().toIso8601String()],
    );
  }

  void logStep({
    required String traceId,
    required String component,
    required String method,
    String level = 'Info',
    required String message,
    Map<String, dynamic>? details,
    int durationMs = 0,
  }) {
    final maskedMsg = SecretMasker.maskText(message);
    final maskedJson = SecretMasker.maskText(jsonEncode(details ?? const {}));
    _db.execute(
      '''INSERT INTO local_diagnostic_logs
         (trace_id, component, method, level, message, details_json, duration_ms, created_at_iso)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?);''',
      [
        traceId,
        component,
        method,
        level,
        maskedMsg,
        maskedJson,
        durationMs,
        DateTime.now().toUtc().toIso8601String(),
      ],
    );
  }

  void logException(
    Object error,
    StackTrace stackTrace, {
    String component = 'GlobalFlutterGuard',
    String method = 'onError',
  }) {
    logStep(
      traceId: 'exc-${DateTime.now().microsecondsSinceEpoch}',
      component: component,
      method: method,
      level: 'Error',
      message: error.toString(),
      details: {'stack': stackTrace.toString().split('\n').take(12).join('\n')},
    );
  }

  List<MobileDiagnosticLog> listRecentLogs({int limit = 100}) {
    final rows = _db.select(
      'SELECT * FROM local_diagnostic_logs ORDER BY id DESC LIMIT ?;',
      [limit],
    );
    return rows
        .map(
          (r) => MobileDiagnosticLog(
            id: r['id'] as int,
            traceId: r['trace_id'] as String,
            component: r['component'] as String,
            method: r['method'] as String,
            level: r['level'] as String,
            message: r['message'] as String,
            detailsJson: r['details_json'] as String,
            durationMs: r['duration_ms'] as int,
            createdAtIso: r['created_at_iso'] as String,
          ),
        )
        .toList();
  }

  String exportLogsJson({int limit = 250}) {
    final logs = listRecentLogs(limit: limit);
    return const JsonEncoder.withIndent('  ')
        .convert(logs.map((l) => l.toJson()).toList());
  }

  void dispose() => _db.dispose();
}
