import 'dart:typed_data';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';

import 'package:wbtoon_mobile/core/backend/translation_backend.dart';
import 'package:wbtoon_mobile/core/models/mobile_models.dart';
import 'package:wbtoon_mobile/features/bubble_control/bubble_control_screen.dart';

class _FakeOverlayBackend implements ITranslationBackend {
  int translateCalls = 0;

  @override
  TranslationMode get mode => TranslationMode.direct;

  @override
  Future<bool> testConnection(MobileAiConfig config) async => true;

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
    translateCalls++;
    return MobileChapterResult(
      seriesTitle: seriesTitle,
      chapterNumber: chapterNumber,
      mode: TranslationMode.direct,
      cacheHit: false,
      modelUsed: 'fake-model',
      elapsedMs: 12,
      pages: [
        MobilePageResult(
          pageIndex: 0,
          width: 400,
          height: 800,
          originalBytes: Uint8List(4),
          translatedBytes: Uint8List(4),
          storageUri: 'mem://page0',
          textLayers: const [
            MobileTextLayer(
              blockId: 'b1',
              bbox: [20, 40, 160, 50],
              sourceText: 'Hello',
              translatedText: 'Merhaba',
              fontSize: 18,
              textColorHex: '#141413',
              fontFamily: 'dialogue_sans',
              fontWeight: 'regular',
              containerType: 'speech_bubble',
              inpaintTier: 'solid_fill',
            ),
          ],
        ),
      ],
    );
  }
}

void main() {
  test('BubbleOverlayController debounces identical frames in autoScroll mode', () async {
    final controller = BubbleOverlayController();
    final backend = _FakeOverlayBackend();
    final cfg = MobileAiConfig();

    final firstBoxes = await controller.translateCapturedFrame(
      pngBytes: Uint8List.fromList([1, 2, 3]),
      frameSignature: 987654,
      mode: BubbleCaptureMode.autoScrollDebounce,
      backend: backend,
      config: cfg,
    );
    expect(firstBoxes.length, 1);
    expect(firstBoxes.first.text, 'Merhaba');
    expect(backend.translateCalls, 1);

    // Same frame signature should skip translation in autoScrollDebounce mode
    final secondBoxes = await controller.translateCapturedFrame(
      pngBytes: Uint8List.fromList([1, 2, 3]),
      frameSignature: 987654,
      mode: BubbleCaptureMode.autoScrollDebounce,
      backend: backend,
      config: cfg,
    );
    expect(secondBoxes, isEmpty);
    expect(backend.translateCalls, 1);

    // Manual tap forces re-translation even on the same frame signature
    final manualBoxes = await controller.translateCapturedFrame(
      pngBytes: Uint8List.fromList([1, 2, 3]),
      frameSignature: 987654,
      mode: BubbleCaptureMode.manualTap,
      backend: backend,
      config: cfg,
    );
    expect(manualBoxes.length, 1);
    expect(backend.translateCalls, 2);
  });

  testWidgets('BubbleControlScreen renders permission wizard and mode controls', (tester) async {
    await tester.pumpWidget(
      const ProviderScope(
        child: MaterialApp(home: BubbleControlScreen()),
      ),
    );
    await tester.pump();
    expect(find.text('ADIM 1 — Android İzin Sihirbazı'), findsOneWidget);
    expect(find.text('Balonu Başlat'), findsOneWidget);
    expect(find.text('Manuel Dokunuş'), findsOneWidget);
    expect(find.text('Oto Scroll'), findsOneWidget);
  });
}
