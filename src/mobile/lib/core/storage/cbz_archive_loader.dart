/// Extracts ordered webtoon image pages from .cbz / .zip chapter archives or image files.
library;

import 'dart:typed_data';
import 'package:archive/archive.dart';
import 'package:path/path.dart' as p;

import '../models/mobile_models.dart';

class CbzArchiveLoader {
  CbzArchiveLoader._();

  static const Set<String> _imageExtensions = {'.png', '.jpg', '.jpeg', '.webp'};

  static List<MobilePageInput> fromCbzBytes(Uint8List cbzBytes) {
    final archive = ZipDecoder().decodeBytes(cbzBytes);
    final entries = archive.files
        .where((f) => f.isFile && _imageExtensions.contains(p.extension(f.name).toLowerCase()))
        .toList()
      ..sort((a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()));

    final pages = <MobilePageInput>[];
    for (var i = 0; i < entries.length; i++) {
      pages.add(
        MobilePageInput(
          pageIndex: i,
          fileName: p.basename(entries[i].name),
          bytes: Uint8List.fromList(entries[i].content as List<int>),
        ),
      );
    }
    return pages;
  }
}
