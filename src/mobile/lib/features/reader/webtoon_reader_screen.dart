/// 120 fps zero-OOM vertical webtoon reader + CBZ/image upload + layer inspector.
library;

import 'dart:io';
import 'dart:typed_data';
import 'package:file_picker/file_picker.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/models/mobile_models.dart';
import '../../core/state/mobile_providers.dart';
import '../../core/storage/cbz_archive_loader.dart';

class WebtoonReaderScreen extends ConsumerStatefulWidget {
  const WebtoonReaderScreen({super.key});

  @override
  ConsumerState<WebtoonReaderScreen> createState() => _WebtoonReaderScreenState();
}

class _WebtoonReaderScreenState extends ConsumerState<WebtoonReaderScreen> {
  final _seriesCtrl = TextEditingController(text: 'Return of Mount Hua');
  final _chapterCtrl = TextEditingController(text: '101');
  String _sourceLang = 'ko';

  @override
  void dispose() {
    _seriesCtrl.dispose();
    _chapterCtrl.dispose();
    super.dispose();
  }

  Future<void> _pickAndTranslate() async {
    final picked = await FilePicker.platform.pickFiles(
      allowMultiple: true,
      type: FileType.custom,
      allowedExtensions: ['png', 'jpg', 'jpeg', 'webp', 'cbz'],
      withData: true,
    );
    if (picked == null || picked.files.isEmpty) return;

    final pages = <MobilePageInput>[];
    for (var i = 0; i < picked.files.length; i++) {
      final f = picked.files[i];
      final bytes = f.bytes ?? (f.path != null ? await File(f.path!).readAsBytes() : Uint8List(0));
      if (bytes.isEmpty) continue;
      if (f.name.toLowerCase().endsWith('.cbz')) {
        pages.addAll(CbzArchiveLoader.fromCbzBytes(bytes));
      } else {
        pages.add(MobilePageInput(pageIndex: pages.length, fileName: f.name, bytes: bytes));
      }
    }

    final chapNum = double.tryParse(_chapterCtrl.text.trim()) ?? 1.0;
    await ref.read(readerSessionProvider.notifier).translatePages(
          seriesTitle: _seriesCtrl.text.trim().isEmpty ? 'Untitled Series' : _seriesCtrl.text.trim(),
          chapterNumber: chapNum,
          sourceLang: _sourceLang,
          targetLang: 'tr',
          pages: pages,
        );
  }

  @override
  Widget build(BuildContext context) {
    final session = ref.watch(readerSessionProvider);
    final cfg = ref.watch(aiConfigProvider);
    final chapter = session.chapter;

    return Column(
      children: [
        Container(
          color: const Color(0xFF111827),
          padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
          child: Column(
            children: [
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _seriesCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Seri Adı',
                        isDense: true,
                        border: OutlineInputBorder(),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  SizedBox(
                    width: 68,
                    child: TextField(
                      controller: _chapterCtrl,
                      keyboardType: TextInputType.number,
                      decoration: const InputDecoration(
                        labelText: 'Bölüm',
                        isDense: true,
                        border: OutlineInputBorder(),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  DropdownButton<String>(
                    value: _sourceLang,
                    items: const [
                      DropdownMenuItem(value: 'ko', child: Text('KO')),
                      DropdownMenuItem(value: 'ja', child: Text('JA')),
                      DropdownMenuItem(value: 'en', child: Text('EN')),
                    ],
                    onChanged: (v) => setState(() => _sourceLang = v ?? 'ko'),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  FilledButton.icon(
                    onPressed: session.isTranslating ? null : _pickAndTranslate,
                    icon: const Icon(Icons.upload_file),
                    label: Text(cfg.mode == TranslationMode.direct ? 'Sayfa / .CBZ Çevir (Direct)' : 'Sunucuda Çevir'),
                  ),
                  const SizedBox(width: 8),
                  if (chapter != null)
                    SegmentedButton<bool>(
                      segments: const [
                        ButtonSegment(value: false, label: Text('Türkçe')),
                        ButtonSegment(value: true, label: Text('Orijinal')),
                      ],
                      selected: {session.showOriginal},
                      onSelectionChanged: (s) => ref.read(readerSessionProvider.notifier).toggleOriginal(s.first),
                    ),
                ],
              ),
              if (session.isTranslating) ...[
                const SizedBox(height: 6),
                LinearProgressIndicator(value: session.progress),
              ],
              Align(
                alignment: Alignment.centerLeft,
                child: Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(
                    session.errorMessage ?? session.statusText,
                    style: TextStyle(
                      fontSize: 12,
                      color: session.errorMessage != null ? Colors.redAccent : Colors.white70,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: chapter == null
              ? const Center(
                  child: Padding(
                    padding: EdgeInsets.all(24),
                    child: Text(
                      'Sunucusuz Telefon Modu (Direct Mode) aktif.\nBir webtoon sayfası veya .cbz arşivi seçtiğinde 0px kesintisiz dikey okuyucu burada açılır.',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: Colors.white60),
                    ),
                  ),
                )
              : InteractiveViewer(
                  minScale: 1.0,
                  maxScale: 3.5,
                  child: ListView.builder(
                    padding: EdgeInsets.zero,
                    scrollCacheExtent: const ScrollCacheExtent.pixels(1800),
                    itemCount: chapter.pages.length,
                    itemBuilder: (ctx, idx) {
                      final page = chapter.pages[idx];
                      final displayBytes = session.showOriginal ? page.originalBytes : page.translatedBytes;
                      return GestureDetector(
                        onLongPress: () => _showLayersSheet(ctx, page),
                        child: Image.memory(
                          displayBytes,
                          fit: BoxFit.fitWidth,
                          gaplessPlayback: true,
                        ),
                      );
                    },
                  ),
                ),
        ),
      ],
    );
  }

  void _showLayersSheet(BuildContext context, MobilePageResult page) {
    showModalBottomSheet<void>(
      context: context,
      builder: (_) => ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Text('Sayfa ${page.pageIndex + 1} Katmanları (${page.textLayers.length})', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
          const SizedBox(height: 8),
          for (final l in page.textLayers)
            ListTile(
              dense: true,
              title: Text(l.translatedText),
              subtitle: Text('${l.containerType} • ${l.fontFamily} (${l.fontSize}px) • ${l.textColorHex}'),
            ),
        ],
      ),
    );
  }
}
