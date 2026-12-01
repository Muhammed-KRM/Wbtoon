/// Flutter Bubble Overlay permission wizard, scroll-debounce controller & Android MethodChannel bridge.
library;

import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/backend/translation_backend.dart';
import '../../core/models/mobile_models.dart';

enum BubbleCaptureMode { manualTap, autoScrollDebounce }

class BubblePermissionStatus {
  const BubblePermissionStatus({
    required this.overlayGranted,
    required this.mediaProjectionGranted,
    required this.serviceRunning,
  });

  final bool overlayGranted;
  final bool mediaProjectionGranted;
  final bool serviceRunning;

  bool get readyToStart => overlayGranted && mediaProjectionGranted;
}

class BubbleOverlayBoxDto {
  const BubbleOverlayBoxDto({
    required this.left,
    required this.top,
    required this.width,
    required this.height,
    required this.text,
  });

  final double left;
  final double top;
  final double width;
  final double height;
  final String text;

  Map<String, dynamic> toChannelMap() => <String, dynamic>{
        'left': left,
        'top': top,
        'width': width,
        'height': height,
        'text': text,
        'bgColorHex': '#F7F4EC',
        'textColorHex': '#141413',
      };
}

class BubbleOverlayController {
  BubbleOverlayController({MethodChannel? channel})
      : _channel = channel ?? const MethodChannel('com.wbtoon.mobile/bubble');

  final MethodChannel _channel;
  int? _lastFrameSignature;

  int? get lastFrameSignature => _lastFrameSignature;

  Future<BubblePermissionStatus> getStatus() async {
    try {
      final map = await _channel.invokeMapMethod<String, dynamic>('getBubbleStatus');
      return BubblePermissionStatus(
        overlayGranted: map?['overlayGranted'] == true,
        mediaProjectionGranted: map?['mediaProjectionGranted'] == true,
        serviceRunning: map?['serviceRunning'] == true,
      );
    } catch (_) {
      return const BubblePermissionStatus(
        overlayGranted: false,
        mediaProjectionGranted: false,
        serviceRunning: false,
      );
    }
  }

  Future<void> requestOverlayPermission() async {
    await _channel.invokeMethod<void>('requestOverlayPermission');
  }

  Future<bool> requestMediaProjection() async {
    final granted = await _channel.invokeMethod<bool>('requestMediaProjection');
    return granted == true;
  }

  Future<void> startService() async {
    await _channel.invokeMethod<void>('startBubbleService');
  }

  Future<void> stopService() async {
    _lastFrameSignature = null;
    await _channel.invokeMethod<void>('stopBubbleService');
  }

  bool shouldProcessFrame(int signature, {required BubbleCaptureMode mode}) {
    if (mode == BubbleCaptureMode.manualTap) {
      _lastFrameSignature = signature;
      return true;
    }
    if (_lastFrameSignature == signature) {
      return false;
    }
    _lastFrameSignature = signature;
    return true;
  }

  Future<List<BubbleOverlayBoxDto>> translateCapturedFrame({
    required Uint8List pngBytes,
    required int frameSignature,
    required BubbleCaptureMode mode,
    required ITranslationBackend backend,
    required MobileAiConfig config,
    String sourceLang = 'ko',
    String targetLang = 'tr',
  }) async {
    if (!shouldProcessFrame(frameSignature, mode: mode)) {
      return const [];
    }

    final result = await backend.translateChapterPages(
      config: config,
      seriesTitle: 'LiveScreenOverlay',
      chapterNumber: 1,
      sourceLang: sourceLang,
      targetLang: targetLang,
      pages: [MobilePageInput(pageIndex: 0, fileName: 'screen.png', bytes: pngBytes)],
    );

    if (result.pages.isEmpty) return const [];
    final boxes = result.pages.first.textLayers.map((layer) {
      final b = layer.bbox;
      return BubbleOverlayBoxDto(
        left: b.isNotEmpty ? b[0].toDouble() : 16,
        top: b.length > 1 ? b[1].toDouble() : 16,
        width: b.length > 2 ? b[2].toDouble() : 180,
        height: b.length > 3 ? b[3].toDouble() : 48,
        text: layer.translatedText,
      );
    }).toList();

    try {
      await _channel.invokeMethod<void>('renderOverlayBoxes', {
        'boxes': [for (final box in boxes) box.toChannelMap()],
      });
    } catch (_) {
      // Safe no-op in headless unit tests
    }
    return boxes;
  }
}

class BubbleControlScreen extends ConsumerStatefulWidget {
  const BubbleControlScreen({super.key, this.controller});

  final BubbleOverlayController? controller;

  @override
  ConsumerState<BubbleControlScreen> createState() => _BubbleControlScreenState();
}

class _BubbleControlScreenState extends ConsumerState<BubbleControlScreen> {
  late final BubbleOverlayController _controller = widget.controller ?? BubbleOverlayController();
  BubblePermissionStatus _status = const BubblePermissionStatus(
    overlayGranted: false,
    mediaProjectionGranted: false,
    serviceRunning: false,
  );
  BubbleCaptureMode _mode = BubbleCaptureMode.manualTap;
  String? _statusMessage;

  @override
  void initState() {
    super.initState();
    _refreshStatus();
  }

  Future<void> _refreshStatus() async {
    final s = await _controller.getStatus();
    if (mounted) setState(() => _status = s);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Yüzen Ekran Çevirici')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          const Text(
            'ADIM 1 — Android İzin Sihirbazı',
            style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
          ),
          const SizedBox(height: 8),
          Card(
            child: ListTile(
              title: const Text('Diğer Uygulamaların Üstünde Göster (Overlay)'),
              subtitle: Text(_status.overlayGranted ? 'İzin Verildi' : 'İzin Bekleniyor'),
              trailing: OutlinedButton(
                onPressed: () async {
                  await _controller.requestOverlayPermission();
                  await _refreshStatus();
                },
                child: Text(_status.overlayGranted ? 'Hazır' : 'İzin Ver'),
              ),
            ),
          ),
          Card(
            child: ListTile(
              title: const Text('Ekran Yakalama İzni (MediaProjection API 34+)'),
              subtitle: Text(_status.mediaProjectionGranted ? 'İzin Verildi' : 'İzin Bekleniyor'),
              trailing: OutlinedButton(
                onPressed: () async {
                  await _controller.requestMediaProjection();
                  await _refreshStatus();
                },
                child: Text(_status.mediaProjectionGranted ? 'Hazır' : 'Onayla'),
              ),
            ),
          ),
          const SizedBox(height: 16),
          const Text(
            'ADIM 2 — Çeviri Tetikleme Modu',
            style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
          ),
          const SizedBox(height: 8),
          SegmentedButton<BubbleCaptureMode>(
            segments: const [
              ButtonSegment(value: BubbleCaptureMode.manualTap, label: Text('Manuel Dokunuş')),
              ButtonSegment(value: BubbleCaptureMode.autoScrollDebounce, label: Text('Oto Scroll')),
            ],
            selected: {_mode},
            onSelectionChanged: (sel) => setState(() => _mode = sel.first),
          ),
          const SizedBox(height: 16),
          Row(
            children: [
              Expanded(
                child: FilledButton.icon(
                  onPressed: () async {
                    await _controller.startService();
                    await _refreshStatus();
                    setState(() => _statusMessage = 'Yüzen [ WB ] balonu başlatıldı.');
                  },
                  icon: const Icon(Icons.bubble_chart),
                  label: const Text('Balonu Başlat'),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: () async {
                    await _controller.stopService();
                    await _refreshStatus();
                    setState(() => _statusMessage = 'Yüzen balon durduruldu.');
                  },
                  icon: const Icon(Icons.stop),
                  label: const Text('Durdur'),
                ),
              ),
            ],
          ),
          if (_statusMessage != null) ...[
            const SizedBox(height: 10),
            Text(_statusMessage!, style: const TextStyle(fontWeight: FontWeight.w700)),
          ],
        ],
      ),
    );
  }
}
