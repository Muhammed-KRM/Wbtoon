/// Hybrid mobile inpainter (solid-fill / native INT8 LaMa / Dart fallback) and Turkish Canvas typesetter.
library;

import 'dart:async';
import 'dart:math' as math;
import 'dart:ui' as ui;
import 'package:flutter/painting.dart';
import 'package:flutter/services.dart';
import 'package:image/image.dart' as img;

import '../models/mobile_models.dart';
import 'mobile_ocr_and_style.dart';

class MobileRenderBlockInput {
  const MobileRenderBlockInput({
    required this.ocrBlock,
    required this.translatedText,
    required this.styleHint,
  });

  final MobileOcrBlock ocrBlock;
  final String translatedText;
  final String styleHint;
}

class MobileInpainterAndTypesetter {
  MobileInpainterAndTypesetter({MethodChannel? inpainterChannel})
      : _channel = inpainterChannel ?? const MethodChannel('com.wbtoon.mobile/inpainter');

  final MethodChannel _channel;

  Future<({Uint8List pngBytes, int width, int height, List<MobileTextLayer> layers})> renderPage({
    required Uint8List sourceBytes,
    required List<MobileRenderBlockInput> blocks,
  }) async {
    final decoded = img.decodeImage(sourceBytes);
    if (decoded == null) {
      throw FormatException('Görüntü çözümlenemedi (${sourceBytes.length} bayt).');
    }

    // 1. Inpaint source text regions
    final texturedRegions = <Map<String, dynamic>>[];
    for (final item in blocks) {
      final b = item.ocrBlock;
      if (b.isSolidBubble) {
        _fillSolidRect(decoded, b.bbox, b.bgRgb);
      } else {
        texturedRegions.add({'bbox': b.bbox});
      }
    }

    img.Image workingImg = decoded;
    if (texturedRegions.isNotEmpty) {
      final encodedBeforeLama = Uint8List.fromList(img.encodePng(decoded));
      Uint8List? nativeLamaOut;
      try {
        nativeLamaOut = await _channel.invokeMethod<Uint8List>('inpaintRegions', {
          'imageBytes': encodedBeforeLama,
          'regions': texturedRegions,
        });
      } on MissingPluginException {
        nativeLamaOut = null;
      }

      if (nativeLamaOut != null && nativeLamaOut.isNotEmpty) {
        workingImg = img.decodeImage(nativeLamaOut) ?? decoded;
      } else {
        for (final item in blocks.where((e) => !e.ocrBlock.isSolidBubble)) {
          _inpaintTexturedPatchFallback(workingImg, item.ocrBlock.bbox);
        }
      }
    }

    // 2. Typeset Turkish text using Flutter Canvas (native TrueType bundled fonts)
    final cleanedPng = Uint8List.fromList(img.encodePng(workingImg));
    final uiBase = await _decodeUiImage(cleanedPng);
    final recorder = ui.PictureRecorder();
    final canvas = Canvas(recorder);
    canvas.drawImage(uiBase, Offset.zero, Paint());

    final layers = <MobileTextLayer>[];
    for (final item in blocks) {
      final txt = item.translatedText.trim();
      if (txt.isEmpty) continue;
      final b = item.ocrBlock;
      final family = _resolveFontFamily(b.style, item.styleHint);
      final fitted = _fitParagraph(
        text: txt,
        boxW: math.max(24.0, b.bbox[2].toDouble() - 6.0),
        boxH: math.max(18.0, b.bbox[3].toDouble() - 4.0),
        fontFamily: family,
        isBold: b.style.fontWeight == 'bold' || item.styleHint == 'shout' || item.styleHint == 'sfx',
        fgColor: Color.fromARGB(255, b.style.fgRgb[0], b.style.fgRgb[1], b.style.fgRgb[2]),
        strokeColor: b.style.strokeRgb == null
            ? null
            : Color.fromARGB(255, b.style.strokeRgb![0], b.style.strokeRgb![1], b.style.strokeRgb![2]),
        strokeWidth: b.style.strokeWidthPx.toDouble(),
      );

      final bx = b.bbox[0].toDouble();
      final by = b.bbox[1].toDouble();
      final bw = b.bbox[2].toDouble();
      final bh = b.bbox[3].toDouble();
      final dx = bx + (bw - fitted.painter.width) / 2.0;
      final dy = by + (bh - fitted.painter.height) / 2.0;

      if (fitted.strokePainter != null) {
        fitted.strokePainter!.paint(canvas, Offset(dx, dy));
      }
      fitted.painter.paint(canvas, Offset(dx, dy));

      layers.add(
        MobileTextLayer(
          blockId: b.id,
          bbox: b.bbox,
          sourceText: b.text,
          translatedText: txt,
          fontSize: fitted.fontSize,
          textColorHex: b.style.textColorHex,
          fontFamily: b.style.archetype,
          fontWeight: b.style.fontWeight,
          strokeColorHex: b.style.strokeColorHex,
          strokeWidth: b.style.strokeWidthPx,
          containerType: b.style.containerType,
          inpaintTier: b.isSolidBubble ? 'solid_fill' : 'mobile_inpaint',
        ),
      );
    }

    final picture = recorder.endRecording();
    final renderedUi = await picture.toImage(workingImg.width, workingImg.height);
    final byteData = await renderedUi.toByteData(format: ui.ImageByteFormat.png);
    uiBase.dispose();
    renderedUi.dispose();

    return (
      pngBytes: byteData!.buffer.asUint8List(),
      width: workingImg.width,
      height: workingImg.height,
      layers: layers,
    );
  }

  static Future<ui.Image> _decodeUiImage(Uint8List bytes) {
    final completer = Completer<ui.Image>();
    ui.decodeImageFromList(bytes, completer.complete);
    return completer.future;
  }

  static void _fillSolidRect(img.Image target, List<int> bbox, List<int> bgRgb) {
    final x0 = math.max(0, bbox[0] - 4);
    final y0 = math.max(0, bbox[1] - 3);
    final x1 = math.min(target.width, bbox[0] + bbox[2] + 4);
    final y1 = math.min(target.height, bbox[1] + bbox[3] + 3);
    for (var y = y0; y < y1; y++) {
      for (var x = x0; x < x1; x++) {
        target.setPixelRgb(x, y, bgRgb[0], bgRgb[1], bgRgb[2]);
      }
    }
  }

  static void _inpaintTexturedPatchFallback(img.Image target, List<int> bbox) {
    final x0 = math.max(1, bbox[0]);
    final y0 = math.max(1, bbox[1]);
    final x1 = math.min(target.width - 2, bbox[0] + bbox[2]);
    final y1 = math.min(target.height - 2, bbox[1] + bbox[3]);
    for (var y = y0; y < y1; y++) {
      final leftPx = target.getPixel(x0 - 1, y);
      final rightPx = target.getPixel(x1 + 1, y);
      final span = math.max(1, x1 - x0);
      for (var x = x0; x < x1; x++) {
        final t = (x - x0) / span;
        final topPx = target.getPixel(x, y0 - 1);
        final botPx = target.getPixel(x, y1 + 1);
        final ty = (y - y0) / math.max(1, y1 - y0);
        final hr = leftPx.r * (1 - t) + rightPx.r * t;
        final hg = leftPx.g * (1 - t) + rightPx.g * t;
        final hb = leftPx.b * (1 - t) + rightPx.b * t;
        final vr = topPx.r * (1 - ty) + botPx.r * ty;
        final vg = topPx.g * (1 - ty) + botPx.g * ty;
        final vb = topPx.b * (1 - ty) + botPx.b * ty;
        target.setPixelRgb(
          x,
          y,
          ((hr + vr) * 0.5).round().clamp(0, 255),
          ((hg + vg) * 0.5).round().clamp(0, 255),
          ((hb + vb) * 0.5).round().clamp(0, 255),
        );
      }
    }
  }

  static String _resolveFontFamily(MobileTextStyle style, String hint) {
    if (style.containerType == 'system_window' || hint == 'system') {
      return 'WbtoonSystem';
    }
    if (style.containerType == 'free_text_or_sfx' || hint == 'sfx') {
      return 'WbtoonSfx';
    }
    if (style.fontWeight == 'bold' || hint == 'shout') {
      return 'WbtoonShout';
    }
    return 'WbtoonDialogue';
  }

  static ({int fontSize, TextPainter painter, TextPainter? strokePainter}) _fitParagraph({
    required String text,
    required double boxW,
    required double boxH,
    required String fontFamily,
    required bool isBold,
    required Color fgColor,
    Color? strokeColor,
    double strokeWidth = 0,
  }) {
    var lo = 9;
    var hi = 40;
    var bestSize = 11;

    while (lo <= hi) {
      final mid = (lo + hi) ~/ 2;
      final p = TextPainter(
        text: TextSpan(
          text: text,
          style: TextStyle(
            fontFamily: fontFamily,
            fontSize: mid.toDouble(),
            fontWeight: isBold ? FontWeight.w800 : FontWeight.w500,
            height: 1.15,
            color: fgColor,
          ),
        ),
        textAlign: TextAlign.center,
        textDirection: TextDirection.ltr,
      )..layout(maxWidth: boxW);
      if (p.height <= boxH && p.width <= boxW) {
        bestSize = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    final fillPainter = TextPainter(
      text: TextSpan(
        text: text,
        style: TextStyle(
          fontFamily: fontFamily,
          fontSize: bestSize.toDouble(),
          fontWeight: isBold ? FontWeight.w800 : FontWeight.w500,
          height: 1.15,
          color: fgColor,
        ),
      ),
      textAlign: TextAlign.center,
      textDirection: TextDirection.ltr,
    )..layout(maxWidth: boxW);

    TextPainter? strokePainter;
    if (strokeColor != null && strokeWidth > 0) {
      strokePainter = TextPainter(
        text: TextSpan(
          text: text,
          style: TextStyle(
            fontFamily: fontFamily,
            fontSize: bestSize.toDouble(),
            fontWeight: isBold ? FontWeight.w800 : FontWeight.w500,
            height: 1.15,
            foreground: Paint()
              ..style = PaintingStyle.stroke
              ..strokeWidth = strokeWidth * 2
              ..strokeJoin = StrokeJoin.round
              ..color = strokeColor,
          ),
        ),
        textAlign: TextAlign.center,
        textDirection: TextDirection.ltr,
      )..layout(maxWidth: boxW);
    }

    return (fontSize: bestSize, painter: fillPainter, strokePainter: strokePainter);
  }
}
