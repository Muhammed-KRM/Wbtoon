/// Offline translated series library and 3-way mobile storage selector screen.
library;

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/models/mobile_models.dart';
import '../../core/state/mobile_providers.dart';

class MobileLibraryScreen extends ConsumerStatefulWidget {
  const MobileLibraryScreen({super.key});

  @override
  ConsumerState<MobileLibraryScreen> createState() => _MobileLibraryScreenState();
}

class _MobileLibraryScreenState extends ConsumerState<MobileLibraryScreen> {
  Future<void> _pickSafFolder() async {
    final uri = await ref.read(folderStorageProvider).pickSafFolder();
    if (uri != null && uri.isNotEmpty) {
      ref.read(aiConfigProvider.notifier).setSafUri(uri);
      ref.read(aiConfigProvider.notifier).setStorageTarget(MobileStorageTarget.androidSafFolder);
    }
  }

  @override
  Widget build(BuildContext context) {
    final db = ref.watch(localDbProvider);
    final cfg = ref.watch(aiConfigProvider);
    final series = db.listSeries();

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Depolama Hedefi (3-Yönlü Mobil Yönlendirici)', style: TextStyle(fontWeight: FontWeight.bold)),
                const SizedBox(height: 8),
                DropdownButtonFormField<MobileStorageTarget>(
                  initialValue: cfg.storageTarget,
                  decoration: const InputDecoration(border: OutlineInputBorder(), isDense: true),
                  items: const [
                    DropdownMenuItem(value: MobileStorageTarget.appDocuments, child: Text('Uygulama Klasörü (Varsayılan)')),
                    DropdownMenuItem(value: MobileStorageTarget.androidSafFolder, child: Text('Telefon Klasörü (Android SAF)')),
                    DropdownMenuItem(value: MobileStorageTarget.googleDriveFolder, child: Text('Google Drive Klasörü (OAuth2)')),
                  ],
                  onChanged: (v) {
                    if (v != null) ref.read(aiConfigProvider.notifier).setStorageTarget(v);
                  },
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    OutlinedButton.icon(
                      onPressed: _pickSafFolder,
                      icon: const Icon(Icons.folder_open),
                      label: const Text('SAF Klasör Seç'),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        cfg.safTreeUri ?? 'Seçili harici klasör yok',
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(fontSize: 12, color: Colors.white60),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        Text('Yerel Seriler (${series.length})', style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
        const SizedBox(height: 8),
        if (series.isEmpty)
          const Card(
            child: Padding(
              padding: EdgeInsets.all(16),
              child: Text('Henüz çevrilmiş seri yok. Okuyucu sekmesinden bir görsel veya .cbz seçin.'),
            ),
          )
        else
          for (final s in series)
            Card(
              child: ListTile(
                leading: const Icon(Icons.menu_book),
                title: Text(s.title),
                subtitle: Text('${s.sourceLang.toUpperCase()} -> ${s.targetLang.toUpperCase()} • ${s.chapterCount} bölüm'),
                trailing: Text(s.updatedAtIso.substring(0, 10), style: const TextStyle(fontSize: 11, color: Colors.white54)),
              ),
            ),
      ],
    );
  }
}
