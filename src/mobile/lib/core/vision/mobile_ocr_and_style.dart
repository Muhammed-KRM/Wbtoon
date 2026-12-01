/// On-device ML Kit v2 OCR bridge, watermark/URL guard, and pixel-level style analyzer.
library;

import 'dart:io';
import 'dart:math' as math;
import 'dart:typed_data';
import 'package:google_mlkit_text_recognition/google_mlkit_text_recognition.dart';
import 'package:image/image.dart' as img;
import 'package:path/path.dart' as p;

import '../models/mobile_models.dart';

class MobileOcrBlock {
  const MobileOcrBlock({
    required this.id,
    required this.bbox,
    required this.text,
    required this.lang,
    required this.isSolidBubble,
    required this.bgRgb,
    required this.bgVariance,
    required this.style,
  });

  final String id;
  final List<int> bbox;
  final String text;
  final String lang;
  final bool isSolidBubble;
  final List<int> bgRgb;
  final double bgVariance;
  final MobileTextStyle style;
}

abstract interface class MobileOcrEngine {
  Future<List<MobileOcrBlock>> recognizePage(
    Uint8List pageBytes, {
    required String sourceLang,
  });
}

class WatermarkGuard {
  WatermarkGuard._();

  static final RegExp _urlLike = RegExp(
    r'(https?://|www\.|\.(com|net|org|io|co|xyz|gg|top|me|kr|jp|tr)\b|asurascans|reaperscans|flamecomics|webtoons\.com|discord\.gg)',
    caseSensitive: false,
  );

  static bool isWatermarkOrUrl(String text, {required List<int> bbox, required int imgHeight}) {
    final trimmed = text.trim();
    if (trimmed.isEmpty) return true;
    if (_urlLike.hasMatch(trimmed)) return true;
    if (bbox.length >= 4 && bbox[1] > (imgHeight * 0.92) && trimmed.length <= 28 && trimmed.contains('.')) {
      return true;
    }
    return false;
  }
}

class MobileStyleAnalyzer {
  MobileStyleAnalyzer._();

  static ({bool isSolid, List<int> bgRgb, double variance, MobileTextStyle style}) analyzePatch(
    img.Image decoded,
    List<int> bbox,
  ) {
    final x0 = math.max(0, bbox[0]);
    final y0 = math.max(0, bbox[1]);
    final x1 = math.min(decoded.width, x0 + math.max(1, bbox[2]));
    final y1 = math.min(decoded.height, y0 + math.max(1, bbox[3]));
    if (x1 <= x0 || y1 <= y0) {
      return (
        isSolid: true,
        bgRgb: const [255, 255, 255],
        variance: 0.0,
        style: const MobileTextStyle(),
      );
    }

    final borderRs = <int>[];
    final borderGs = <int>[];
    final borderBs = <int>[];
    for (var y = y0; y < y1; y++) {
      for (var x = x0; x < x1; x++) {
        if (x == x0 || x == x1 - 1 || y == y0 || y == y1 - 1) {
          final px = decoded.getPixel(x, y);
          borderRs.add(px.r.toInt());
          borderGs.add(px.g.toInt());
          borderBs.add(px.b.toInt());
        }
      }
    }
    final bgRgb = [
      _median(borderRs),
      _median(borderGs),
      _median(borderBs),
    ];
    final variance = (_variance(borderRs) + _variance(borderGs) + _variance(borderBs)) / 3.0;
    final isSolid = variance <= 35.0;

    final fgRs = <int>[];
    final fgGs = <int>[];
    final fgBs = <int>[];
    for (var y = y0; y < y1; y++) {
      for (var x = x0; x < x1; x++) {
        final px = decoded.getPixel(x, y);
        final diff = math.max(
          (px.r.toInt() - bgRgb[0]).abs(),
          math.max((px.g.toInt() - bgRgb[1]).abs(), (px.b.toInt() - bgRgb[2]).abs()),
        );
        if (diff >= 55) {
          fgRs.add(px.r.toInt());
          fgGs.add(px.g.toInt());
          fgBs.add(px.b.toInt());
        }
      }
    }

    final fgRgb = fgRs.length >= 6
        ? [_median(fgRs), _median(fgGs), _median(fgBs)]
        : ((0.2126 * bgRgb[0] + 0.7152 * bgRgb[1] + 0.0722 * bgRgb[2]) >= 140
            ? [17, 17, 17]
            : [255, 255, 255]);

    final bgLuma = 0.2126 * bgRgb[0] + 0.7152 * bgRgb[1] + 0.0722 * bgRgb[2];
    final area = math.max(1, (x1 - x0) * (y1 - y0));
    final inkRatio = fgRs.length / area;
    final container = !isSolid
        ? 'free_text_or_sfx'
        : (bgLuma < 85.0 ? 'system_window' : 'speech_bubble');
    final weight = inkRatio >= 0.30 ? 'bold' : 'regular';
    final archetype = switch (container) {
      'system_window' => 'system_ui',
      'free_text_or_sfx' => 'sfx_brush',
      _ => weight == 'bold' ? 'shout_action' : 'dialogue_sans',
    };

    return (
      isSolid: isSolid,
      bgRgb: bgRgb,
      variance: variance,
      style: MobileTextStyle(
        containerType: container,
        fgRgb: fgRgb,
        bgRgb: bgRgb,
        strokeRgb: isSolid ? null : (bgLuma >= 140 ? const [255, 255, 255] : const [17, 17, 17]),
        strokeWidthPx: isSolid ? 0 : 3,
        fontWeight: weight,
        archetype: archetype,
      ),
    );
  }

  static int _median(List<int> vals) {
    if (vals.isEmpty) return 255;
    final sorted = List<int>.from(vals)..sort();
    return sorted[sorted.length ~/ 2];
  }

  static double _variance(List<int> vals) {
    if (vals.length < 2) return 0.0;
    final mean = vals.reduce((a, b) => a + b) / vals.length;
    var acc = 0.0;
    for (final v in vals) {
      final d = v - mean;
      acc += d * d;
    }
    return acc / vals.length;
  }
}

class MlKitOcrEngine implements MobileOcrEngine {
  @override
  Future<List<MobileOcrBlock>> recognizePage(
    Uint8List pageBytes, {
    required String sourceLang,
  }) async {
    final decoded = img.decodeImage(pageBytes);
    if (decoded == null) return const [];

    final script = switch (sourceLang.toLowerCase()) {
      'ko' => TextRecognitionScript.korean,
      'ja' => TextRecognitionScript.japanese,
      'zh' => TextRecognitionScript.chinese,
      _ => TextRecognitionScript.latin,
    };

    final tmpDir = await Directory.systemTemp.createTemp('wbtoon_mlkit_');
    final tmpFile = File(p.join(tmpDir.path, 'frame.png'));
    final recognizer = TextRecognizer(script: script);
    try {
      await tmpFile.writeAsBytes(pageBytes, flush: true);
      final inputImage = InputImage.fromFilePath(tmpFile.path);
      final recognized = await recognizer.processImage(inputImage);

      final out = <MobileOcrBlock>[];
      var idx = 0;
      for (final block in recognized.blocks) {
        final rect = block.boundingBox;
        final bbox = [
          rect.left.floor().clamp(0, decoded.width - 1),
          rect.top.floor().clamp(0, decoded.height - 1),
          rect.width.ceil().clamp(4, decoded.width),
          rect.height.ceil().clamp(4, decoded.height),
        ];
        final cleanText = block.text.replaceAll(RegExp(r'\s+'), ' ').trim();
        if (WatermarkGuard.isWatermarkOrUrl(
          cleanText,
          bbox: bbox,
          imgHeight: decoded.height,
        )) {
          continue;
        }
        final analyzed = MobileStyleAnalyzer.analyzePatch(decoded, bbox);
        out.add(
          MobileOcrBlock(
            id: 'mob_tb$idx',
            bbox: bbox,
            text: cleanText,
            lang: sourceLang,
            isSolidBubble: analyzed.isSolid,
            bgRgb: analyzed.bgRgb,
            bgVariance: analyzed.variance,
            style: analyzed.style,
          ),
        );
        idx++;
      }
      return out;
    } finally {
      await recognizer.close();
      await tmpDir.delete(recursive: true);
    }
  }
}
