/// Direct/Server mode switch, 6-stage AI configuration, connection test, and diagnostic log inspector.
library;

import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/models/mobile_models.dart';
import '../../core/state/mobile_providers.dart';
import '../bubble_control/bubble_control_screen.dart';

class MobileSettingsScreen extends ConsumerStatefulWidget {
  const MobileSettingsScreen({super.key});

  @override
  ConsumerState<MobileSettingsScreen> createState() => _MobileSettingsScreenState();
}

class _MobileSettingsScreenState extends ConsumerState<MobileSettingsScreen> {
  final _baseUrlCtrl = TextEditingController();
  final _apiKeyCtrl = TextEditingController();
  final _modelCtrl = TextEditingController();
  final _serverUrlCtrl = TextEditingController();
  MobileStageType _selectedStage = MobileStageType.studioLlm;
  String? _connectionStatus;

  @override
  void initState() {
    super.initState();
    _syncControllersFromStage();
  }

  void _syncControllersFromStage() {
    final cfg = ref.read(aiConfigProvider);
    final s = cfg.stages[_selectedStage]!;
    _baseUrlCtrl.text = s.baseUrl;
    _apiKeyCtrl.text = s.apiKey;
    _modelCtrl.text = s.modelId;
    _serverUrlCtrl.text = cfg.serverBaseUrl;
  }

  @override
  void dispose() {
    _baseUrlCtrl.dispose();
    _apiKeyCtrl.dispose();
    _modelCtrl.dispose();
    _serverUrlCtrl.dispose();
    super.dispose();
  }

  void _saveCurrentStage() {
    final notifier = ref.read(aiConfigProvider.notifier);
    notifier.setServerUrl(_serverUrlCtrl.text.trim());
    final current = ref.read(aiConfigProvider).stages[_selectedStage]!;
    notifier.updateStage(
      _selectedStage,
      current.copyWith(
        baseUrl: _baseUrlCtrl.text.trim(),
        apiKey: _apiKeyCtrl.text.trim(),
        modelId: _modelCtrl.text.trim(),
      ),
    );
    setState(() => _connectionStatus = 'Ayarlar kaydedildi.');
  }

  Future<void> _testConnection() async {
    _saveCurrentStage();
    setState(() => _connectionStatus = 'Bağlantı test ediliyor...');
    try {
      final ok = await ref.read(activeBackendProvider).testConnection(ref.read(aiConfigProvider));
      setState(() => _connectionStatus = ok ? 'Bağlantı başarılı (HTTP 200 OK).' : 'Sunucu yanıt vermedi.');
    } catch (ex) {
      setState(() => _connectionStatus = 'Bağlantı hatası: $ex');
    }
  }

  @override
  Widget build(BuildContext context) {
    final cfg = ref.watch(aiConfigProvider);
    final logs = ref.watch(localDbProvider).listRecentLogs(limit: 25);

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: ListTile(
            leading: const Icon(Icons.picture_in_picture_alt),
            title: const Text('Yüzen Ekran Çevirici (Bubble Translate)'),
            subtitle: const Text('Başka tarayıcı ve uygulamaların üzerinde anlık çeviri'),
            trailing: OutlinedButton(
              onPressed: () {
                Navigator.of(context).push(
                  MaterialPageRoute<void>(builder: (_) => const BubbleControlScreen()),
                );
              },
              child: const Text('Aç →'),
            ),
          ),
        ),
        const SizedBox(height: 12),
        const Text('Çalışma Modu', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
        const SizedBox(height: 8),
        SegmentedButton<TranslationMode>(
          segments: const [
            ButtonSegment(value: TranslationMode.direct, label: Text('Direct (Sunucusuz)')),
            ButtonSegment(value: TranslationMode.server, label: Text('Server (.NET API)')),
          ],
          selected: {cfg.mode},
          onSelectionChanged: (s) => ref.read(aiConfigProvider.notifier).setMode(s.first),
        ),
        const SizedBox(height: 12),
        if (cfg.mode == TranslationMode.server) ...[
          TextField(
            controller: _serverUrlCtrl,
            decoration: const InputDecoration(
              labelText: 'Wbtoon Backend URL (USB adb reverse veya VPS)',
              border: OutlineInputBorder(),
              isDense: true,
            ),
          ),
          const SizedBox(height: 12),
        ],
        const Text('6 Aşamalı AI Model & Proxy Ayarları', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
        const SizedBox(height: 8),
        DropdownButtonFormField<MobileStageType>(
          initialValue: _selectedStage,
          decoration: const InputDecoration(border: OutlineInputBorder(), isDense: true),
          items: const [
            DropdownMenuItem(value: MobileStageType.detection, child: Text('1. Tespit (Detection)')),
            DropdownMenuItem(value: MobileStageType.ocr, child: Text('2. Metin Okuma (OCR)')),
            DropdownMenuItem(value: MobileStageType.liveLlm, child: Text('3. Hızlı / Canlı Çeviri LLM')),
            DropdownMenuItem(value: MobileStageType.studioLlm, child: Text('4. Kaliteli Stüdyo Çeviri LLM')),
            DropdownMenuItem(value: MobileStageType.glossaryExtraction, child: Text('5. Sözlük Terim Çıkarımı')),
            DropdownMenuItem(value: MobileStageType.inpainting, child: Text('6. Görsel Onarım (Inpainting)')),
          ],
          onChanged: (v) {
            if (v == null) return;
            setState(() {
              _selectedStage = v;
              _syncControllersFromStage();
            });
          },
        ),
        const SizedBox(height: 8),
        TextField(
          controller: _modelCtrl,
          decoration: const InputDecoration(labelText: 'Model ID (örn. gemini-3.8-flash-tiered / gemini-4-argon-high)', border: OutlineInputBorder(), isDense: true),
        ),
        const SizedBox(height: 8),
        TextField(
          controller: _baseUrlCtrl,
          decoration: const InputDecoration(labelText: 'Base URL / Özel Proxy', border: OutlineInputBorder(), isDense: true),
        ),
        const SizedBox(height: 8),
        TextField(
          controller: _apiKeyCtrl,
          obscureText: true,
          decoration: const InputDecoration(labelText: 'API Anahtarı (Loglarda maskelenir)', border: OutlineInputBorder(), isDense: true),
        ),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            FilledButton(onPressed: _saveCurrentStage, child: const Text('Kaydet')),
            OutlinedButton(onPressed: _testConnection, child: const Text('Bağlantıyı Test Et')),
            OutlinedButton(
              onPressed: () {
                ref.read(aiConfigProvider.notifier).applyGemini4Preset(_baseUrlCtrl.text.trim(), _apiKeyCtrl.text.trim());
                _syncControllersFromStage();
                setState(() => _connectionStatus = 'Gemini 4 Argon / 3.8 Flash ön-ayarı uygulandı.');
              },
              child: const Text('Gemini 4 Ön-Ayarı'),
            ),
          ],
        ),
        if (_connectionStatus != null) ...[
          const SizedBox(height: 8),
          Text(_connectionStatus!, style: const TextStyle(color: Colors.lightBlueAccent, fontSize: 12)),
        ],
        const Divider(height: 28),
        Row(
          children: [
            Text('Yerel Teşhis Logları (${logs.length})', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
            const Spacer(),
            TextButton.icon(
              onPressed: () async {
                final jsonText = ref.read(localDbProvider).exportLogsJson();
                await Clipboard.setData(ClipboardData(text: jsonText));
                if (context.mounted) {
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(content: Text('Teşhis logları maskelenmiş JSON olarak kopyalandı.')),
                  );
                }
              },
              icon: const Icon(Icons.copy, size: 16),
              label: const Text('JSON Kopyala'),
            ),
          ],
        ),
        for (final log in logs)
          ListTile(
            dense: true,
            contentPadding: EdgeInsets.zero,
            title: Text('[${log.level}] ${log.component}.${log.method}', style: const TextStyle(fontSize: 13)),
            subtitle: Text('${log.message}\n${log.detailsJson}', maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11)),
          ),
      ],
    );
  }
}
