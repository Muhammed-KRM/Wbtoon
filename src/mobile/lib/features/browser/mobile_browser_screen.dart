/// Embedded mobile native WebView hub (Android WebView / iOS WKWebView, safety-guard banner, picker, and batch queue).
library;

import 'dart:convert';
import 'dart:io' show Platform;
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

class QueuedChapterEntry {
  const QueuedChapterEntry({
    required this.url,
    required this.title,
    required this.chapterNumber,
    this.status = 'Sırada',
  });

  final String url;
  final String title;
  final double chapterNumber;
  final String status;
}

class MobileBrowserScreen extends StatefulWidget {
  const MobileBrowserScreen({super.key, this.enablePlatformWebView});

  final bool? enablePlatformWebView;

  @override
  State<MobileBrowserScreen> createState() => _MobileBrowserScreenState();
}

class _MobileBrowserScreenState extends State<MobileBrowserScreen> {
  static const _browserChannel = MethodChannel('com.wbtoon.mobile/browser');

  final _urlCtrl = TextEditingController(text: 'https://www.google.com');
  final _selectorCtrl = TextEditingController();
  final List<QueuedChapterEntry> _queue = [];
  String _safetyWarning = '';
  String _status = 'Google ile başlayın veya okuduğunuz serinin URL adresini girin.';
  bool _pickerActive = false;
  int _capturedStripCount = 0;

  @override
  void initState() {
    super.initState();
    _browserChannel.setMethodCallHandler(_handleNativeEvent);
  }

  Future<dynamic> _handleNativeEvent(MethodCall call) async {
    if (!mounted) return null;
    if (call.method == 'onUrlChanged') {
      final newUrl = call.arguments?.toString();
      if (newUrl != null && newUrl.isNotEmpty) {
        setState(() => _urlCtrl.text = newUrl);
      }
    } else if (call.method == 'onCapturePayload') {
      final raw = call.arguments?.toString() ?? '{}';
      _applyCapturePayloadJson(raw);
    }
    return null;
  }

  void _applyCapturePayloadJson(String raw) {
    if (!raw.trim().startsWith('{')) return;
    final payload = jsonDecode(raw) as Map<String, dynamic>;
    final type = payload['type']?.toString() ?? '';
    if (type == 'safety_blocked') {
      final safety = payload['safety'] as Map<String, dynamic>? ?? const {};
      setState(() {
        _capturedStripCount = 0;
        _safetyWarning = safety['detail']?.toString() ??
            'CAPTCHA veya ücretli bölüm algılandı; otomasyon durduruldu.';
        _status = 'Kullanıcı doğrulaması bekleniyor.';
      });
      return;
    }
    final strips = payload['strips'] as List<dynamic>? ?? const [];
    setState(() {
      _safetyWarning = '';
      _capturedStripCount = strips.length;
      _status = '${strips.length} sayfa görseli Y sırasına göre yakalandı.';
    });
  }

  @override
  void dispose() {
    _browserChannel.setMethodCallHandler(null);
    _urlCtrl.dispose();
    _selectorCtrl.dispose();
    super.dispose();
  }

  Future<void> _navigateToUrl() async {
    final target = _urlCtrl.text.trim();
    setState(() {
      _safetyWarning = '';
      _status = 'Native WebView yükleniyor: $target';
    });
    try {
      final resolved = await _browserChannel.invokeMethod<String>('loadUrl', {'url': target});
      if (mounted && resolved != null && resolved.isNotEmpty) {
        setState(() {
          _urlCtrl.text = resolved;
          _status = 'Native WebView açık: $resolved';
        });
      }
    } on MissingPluginException {
      // Widget tests without Android/iOS host attached
    } on PlatformException catch (e) {
      if (mounted) setState(() => _status = e.message ?? 'Geçersiz veya engellenmiş adres.');
    }
  }

  Future<void> _historyAction(String method) async {
    try {
      await _browserChannel.invokeMethod<bool>(method);
    } on MissingPluginException {
      // Ignored in headless tests
    }
  }

  Future<void> _captureCurrentChapter() async {
    setState(() {
      _safetyWarning = '';
      _status = 'Evrensel DOM ranker betiği çalıştırılıyor...';
    });
    try {
      await _browserChannel.invokeMethod<bool>('triggerCapture', {'selector': _selectorCtrl.text.trim()});
      final raw = await _browserChannel.invokeMethod<String>('getLastPayload');
      if (raw != null && raw.trim().startsWith('{')) {
        _applyCapturePayloadJson(raw);
        return;
      }
    } on MissingPluginException {
      // Headless widget tests run without platform WebView plugin attached.
    }
    setState(() {
      _status = '${_urlCtrl.text.trim()} için yakalama hazır (universal-capture.iife.js).';
    });
  }

  void _addSampleOrDetectedChapters() {
    final base = _urlCtrl.text.trim();
    setState(() {
      _queue.addAll([
        QueuedChapterEntry(url: '$base/chapter-1', title: 'Bölüm 1', chapterNumber: 1),
        QueuedChapterEntry(url: '$base/chapter-2', title: 'Bölüm 2', chapterNumber: 2),
      ]);
      _status = '${_queue.length} bölüm sıralı indirme & çeviri kuyruğuna eklendi.';
    });
  }

  Widget _buildNativeWebViewSurface() {
    final useNative = widget.enablePlatformWebView ?? (Platform.isAndroid || Platform.isIOS);
    if (useNative && Platform.isAndroid) {
      return SizedBox(
        height: 360,
        child: AndroidView(
          viewType: 'com.wbtoon.mobile/native-webview',
          creationParams: {'initialUrl': _urlCtrl.text.trim()},
          creationParamsCodec: const StandardMessageCodec(),
        ),
      );
    }
    if (useNative && Platform.isIOS) {
      return SizedBox(
        height: 360,
        child: UiKitView(
          viewType: 'com.wbtoon.mobile/native-webview',
          creationParams: {'initialUrl': _urlCtrl.text.trim()},
          creationParamsCodec: const StandardMessageCodec(),
        ),
      );
    }
    return Container(
      height: 150,
      decoration: BoxDecoration(border: Border.all(color: Colors.white24)),
      padding: const EdgeInsets.all(12),
      child: Center(
        child: Text(
          'Native WebView hazır (Android WebView / iOS WKWebView)\nHedef: ${_urlCtrl.text.trim()}',
          textAlign: TextAlign.center,
          style: const TextStyle(fontSize: 12),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        Row(
          children: [
            IconButton(
              onPressed: () => _historyAction('goBack'),
              icon: const Icon(Icons.chevron_left),
              tooltip: 'Önceki Sayfa',
            ),
            IconButton(
              onPressed: () => _historyAction('goForward'),
              icon: const Icon(Icons.chevron_right),
              tooltip: 'Sonraki Sayfa',
            ),
            IconButton(
              onPressed: () => _historyAction('reload'),
              icon: const Icon(Icons.refresh),
              tooltip: 'Yenile',
            ),
            Expanded(
              child: TextField(
                controller: _urlCtrl,
                decoration: const InputDecoration(
                  labelText: 'Tarayıcı Adresi',
                  prefixIcon: Icon(Icons.public),
                  border: OutlineInputBorder(),
                  isDense: true,
                ),
                onSubmitted: (_) => _navigateToUrl(),
              ),
            ),
            const SizedBox(width: 8),
            FilledButton(
              onPressed: _navigateToUrl,
              child: const Text('Git'),
            ),
          ],
        ),
        const SizedBox(height: 10),
        if (_safetyWarning.isNotEmpty)
          Card(
            color: const Color(0xFF7F1D1D),
            child: ListTile(
              leading: const Icon(Icons.security, color: Colors.amberAccent),
              title: const Text('Güvenlik / Doğrulama Kapısı Algılandı'),
              subtitle: Text(_safetyWarning),
            ),
          ),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(10),
            child: _buildNativeWebViewSurface(),
          ),
        ),
        const SizedBox(height: 8),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('$_status (Yakalanan panel: $_capturedStripCount)', style: const TextStyle(fontSize: 13)),
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    FilledButton.icon(
                      onPressed: _captureCurrentChapter,
                      icon: const Icon(Icons.camera_enhance),
                      label: const Text('Bu Bölümü Yakala & Çevir'),
                    ),
                    OutlinedButton.icon(
                      onPressed: _addSampleOrDetectedChapters,
                      icon: const Icon(Icons.playlist_add),
                      label: const Text('Seri Bölümlerini Kuyruğa Ekle'),
                    ),
                    OutlinedButton.icon(
                      onPressed: () => setState(() => _pickerActive = !_pickerActive),
                      icon: Icon(_pickerActive ? Icons.check_circle : Icons.touch_app),
                      label: Text(_pickerActive ? 'Öğe Seçici Aktif' : 'Öğe Seçici'),
                    ),
                  ],
                ),
                if (_pickerActive) ...[
                  const SizedBox(height: 10),
                  TextField(
                    controller: _selectorCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Özel CSS Seçici Kuralı (örn. img.panel-img)',
                      border: OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
        const SizedBox(height: 10),
        Text('Sıralı Bölüm Kuyruğu (${_queue.length})', style: const TextStyle(fontWeight: FontWeight.bold)),
        const SizedBox(height: 6),
        if (_queue.isEmpty)
          const Card(
            child: Padding(
              padding: EdgeInsets.all(14),
              child: Text('Kuyrukta bölüm yok. Seri sayfasından "Seri Bölümlerini Kuyruğa Ekle"ye dokunun.'),
            ),
          )
        else
          for (final item in _queue)
            Card(
              child: ListTile(
                dense: true,
                leading: const Icon(Icons.download_for_offline),
                title: Text('${item.title} (#${item.chapterNumber.toStringAsFixed(0)})'),
                subtitle: Text(item.url, maxLines: 1, overflow: TextOverflow.ellipsis),
                trailing: Text(item.status, style: const TextStyle(fontSize: 12, color: Colors.lightBlueAccent)),
              ),
            ),
      ],
    );
  }
}
