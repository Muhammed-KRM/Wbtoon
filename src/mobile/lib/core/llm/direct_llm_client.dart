/// Serverless direct LLM client with `<think>` strip, glossary guard, and single-call extraction.
library;

import 'dart:convert';
import 'package:dio/dio.dart';

import '../models/mobile_models.dart';

class DialogueInputItem {
  const DialogueInputItem({
    required this.id,
    required this.sourceText,
    required this.sourceLang,
  });

  final String id;
  final String sourceText;
  final String sourceLang;
}

class TranslatedDialogueItem {
  const TranslatedDialogueItem({
    required this.id,
    required this.translatedText,
    this.styleHint = 'normal',
  });

  final String id;
  final String translatedText;
  final String styleHint;
}

class GlossaryCandidateItem {
  const GlossaryCandidateItem({
    required this.sourceTerm,
    required this.targetTerm,
  });

  final String sourceTerm;
  final String targetTerm;
}

class DirectLlmResult {
  const DirectLlmResult({
    required this.blocks,
    required this.glossaryCandidates,
    required this.modelUsed,
  });

  final List<TranslatedDialogueItem> blocks;
  final List<GlossaryCandidateItem> glossaryCandidates;
  final String modelUsed;
}

class DirectLlmClient {
  DirectLlmClient({Dio? dio})
      : _dio = dio ??
            Dio(BaseOptions(
              connectTimeout: const Duration(seconds: 25),
              receiveTimeout: const Duration(seconds: 60),
            ));

  final Dio _dio;
  static final RegExp _thinkTagRegex = RegExp(r'<think>[\s\S]*?</think>', caseSensitive: false);
  static final RegExp _jsonFenceRegex = RegExp(r'```(?:json)?\s*([\s\S]*?)```', caseSensitive: false);

  static String cleanThinkAndExtractJson(String raw) {
    final withoutThink = raw.replaceAll(_thinkTagRegex, '').trim();
    final fenceMatch = _jsonFenceRegex.firstMatch(withoutThink);
    if (fenceMatch != null) {
      return fenceMatch.group(1)!.trim();
    }
    final firstBrace = withoutThink.indexOf('{');
    final lastBrace = withoutThink.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return withoutThink.substring(firstBrace, lastBrace + 1);
    }
    return withoutThink;
  }

  /// Deterministic guard validating locked glossary terms with Turkish consonant softening.
  static List<TranslatedDialogueItem> enforceGlossaryGuard({
    required List<DialogueInputItem> inputs,
    required List<TranslatedDialogueItem> outputs,
    required List<LocalGlossaryTerm> glossary,
  }) {
    if (glossary.isEmpty) return outputs;
    final locked = glossary.where((g) => g.isLocked).toList();
    if (locked.isEmpty) return outputs;

    final byId = {for (final i in inputs) i.id: i.sourceText.toLowerCase()};
    return outputs.map((item) {
      final src = byId[item.id] ?? '';
      var updated = item.translatedText;
      for (final term in locked) {
        if (!src.contains(term.sourceTerm.toLowerCase())) continue;
        final stems = _turkishSoftenedVariants(term.targetTerm);
        final lowerOut = updated.toLowerCase();
        final matchesAny = stems.any((s) => lowerOut.contains(s.toLowerCase()));
        if (!matchesAny && updated.trim().isNotEmpty) {
          updated = '$updated (${term.targetTerm})';
        }
      }
      return TranslatedDialogueItem(
        id: item.id,
        translatedText: updated,
        styleHint: item.styleHint,
      );
    }).toList();
  }

  static List<String> _turkishSoftenedVariants(String target) {
    final trimmed = target.trim();
    if (trimmed.isEmpty) return const [];
    final variants = <String>{trimmed};
    const map = {'p': 'b', 'ç': 'c', 't': 'd', 'k': 'ğ', 'P': 'B', 'Ç': 'C', 'T': 'D', 'K': 'Ğ'};
    final last = trimmed[trimmed.length - 1];
    final rep = map[last];
    if (rep != null && trimmed.length >= 2) {
      variants.add('${trimmed.substring(0, trimmed.length - 1)}$rep');
    }
    return variants.toList();
  }

  Future<bool> ping(StageModelSetting setting) async {
    final cleanBase = setting.baseUrl.replaceAll(RegExp(r'/+$'), '');
    if (cleanBase.isEmpty || cleanBase.startsWith('on-device://')) return true;
    final headers = <String, String>{};
    if (setting.apiKey.trim().isNotEmpty) {
      headers['Authorization'] = 'Bearer ${setting.apiKey.trim()}';
    }
    final resp = await _dio.get<dynamic>(
      '$cleanBase/models',
      options: Options(headers: headers),
    );
    return resp.statusCode != null && resp.statusCode! >= 200 && resp.statusCode! < 300;
  }

  Future<DirectLlmResult> translateBatch({
    required StageModelSetting setting,
    required String seriesTitle,
    required String targetLang,
    required List<DialogueInputItem> inputs,
    required List<LocalGlossaryTerm> glossary,
  }) async {
    if (inputs.isEmpty) {
      return DirectLlmResult(blocks: const [], glossaryCandidates: const [], modelUsed: setting.modelId);
    }
    final glossaryLines = glossary
        .map((g) => '- "${g.sourceTerm}" -> "${g.targetTerm}"${g.isLocked ? " [ZORUNLU]" : ""}')
        .join('\n');
    final payloadLines = inputs.map((b) => '{"id":"${b.id}","lang":"${b.sourceLang}","text":${jsonEncode(b.sourceText)}}').join(',\n');

    final systemPrompt = '''
Sen profesyonel bir Webtoon/Manhwa/Manga çevirmenisin ($seriesTitle).
Görev: Verilen metin bloklarını doğal, konuşma diline uygun hedef dile ($targetLang) çevir, her blok için styleHint (normal|shout|whisper|system|narration|sfx) ve yeni özel isim adayı varsa glossaryCandidates döndür.
${glossaryLines.isEmpty ? "" : "Seri Sözlüğü:\n$glossaryLines\n"}
SADECE geçerli JSON döndür:
{"blocks":[{"id":"...","translatedText":"...","styleHint":"normal"}],"glossaryCandidates":[{"sourceTerm":"...","targetTerm":"..."}]}
''';

    final cleanBase = setting.baseUrl.replaceAll(RegExp(r'/+$'), '');
    String content;
    if (setting.provider == MobileLlmProviderKind.geminiOfficial && !cleanBase.contains('/v1')) {
      final url = '$cleanBase/models/${setting.modelId}:generateContent?key=${Uri.encodeQueryComponent(setting.apiKey)}';
      final resp = await _dio.post<Map<String, dynamic>>(
        url,
        data: {
          'contents': [
            {
              'role': 'user',
              'parts': [
                {'text': '$systemPrompt\nBloklar:\n[$payloadLines]'}
              ],
            }
          ],
          'generationConfig': {'temperature': setting.temperature, 'responseMimeType': 'application/json'},
        },
      );
      final candidates = resp.data?['candidates'] as List<dynamic>? ?? const [];
      final first = candidates.isNotEmpty ? candidates.first as Map<String, dynamic> : const {};
      final parts = ((first['content'] as Map<String, dynamic>?)?['parts'] as List<dynamic>?) ?? const [];
      content = parts.isNotEmpty ? ((parts.first as Map<String, dynamic>)['text']?.toString() ?? '{}') : '{}';
    } else {
      final headers = <String, String>{'Content-Type': 'application/json'};
      if (setting.apiKey.trim().isNotEmpty) {
        headers['Authorization'] = 'Bearer ${setting.apiKey.trim()}';
      }
      final resp = await _dio.post<Map<String, dynamic>>(
        '$cleanBase/chat/completions',
        options: Options(headers: headers),
        data: {
          'model': setting.modelId,
          'temperature': setting.temperature,
          'max_tokens': setting.maxTokens,
          'messages': [
            {'role': 'system', 'content': systemPrompt},
            {'role': 'user', 'content': 'Bloklar:\n[$payloadLines]'},
          ],
        },
      );
      final choices = resp.data?['choices'] as List<dynamic>? ?? const [];
      final first = choices.isNotEmpty ? choices.first as Map<String, dynamic> : const {};
      content = ((first['message'] as Map<String, dynamic>?)?['content']?.toString()) ?? '{}';
    }

    final jsonMap = jsonDecode(cleanThinkAndExtractJson(content)) as Map<String, dynamic>;
    final rawBlocks = jsonMap['blocks'] as List<dynamic>? ?? const [];
    final rawCandidates = jsonMap['glossaryCandidates'] as List<dynamic>? ?? const [];

    final parsedBlocks = rawBlocks.map((e) {
      final m = e as Map<String, dynamic>;
      return TranslatedDialogueItem(
        id: m['id']?.toString() ?? '',
        translatedText: m['translatedText']?.toString() ?? '',
        styleHint: m['styleHint']?.toString() ?? 'normal',
      );
    }).toList();

    final parsedCandidates = rawCandidates
        .map((e) {
          final m = e as Map<String, dynamic>;
          return GlossaryCandidateItem(
            sourceTerm: m['sourceTerm']?.toString() ?? '',
            targetTerm: m['targetTerm']?.toString() ?? '',
          );
        })
        .where((c) => c.sourceTerm.isNotEmpty && c.targetTerm.isNotEmpty)
        .toList();

    final guarded = enforceGlossaryGuard(inputs: inputs, outputs: parsedBlocks, glossary: glossary);
    return DirectLlmResult(blocks: guarded, glossaryCandidates: parsedCandidates, modelUsed: setting.modelId);
  }
}
