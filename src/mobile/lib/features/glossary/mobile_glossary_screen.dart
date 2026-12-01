/// Series glossary manager supporting locked guard terms in offline SQLite WAL.
library;

import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/state/mobile_providers.dart';

class MobileGlossaryScreen extends ConsumerStatefulWidget {
  const MobileGlossaryScreen({super.key});

  @override
  ConsumerState<MobileGlossaryScreen> createState() => _MobileGlossaryScreenState();
}

class _MobileGlossaryScreenState extends ConsumerState<MobileGlossaryScreen> {
  final _seriesCtrl = TextEditingController(text: 'Return of Mount Hua');
  final _srcCtrl = TextEditingController();
  final _dstCtrl = TextEditingController();
  bool _lockNew = true;

  @override
  void dispose() {
    _seriesCtrl.dispose();
    _srcCtrl.dispose();
    _dstCtrl.dispose();
    super.dispose();
  }

  void _addTerm() {
    final src = _srcCtrl.text.trim();
    final dst = _dstCtrl.text.trim();
    if (src.isEmpty || dst.isEmpty) return;
    final db = ref.read(localDbProvider);
    final sid = db.ensureSeries(_seriesCtrl.text.trim().isEmpty ? 'Return of Mount Hua' : _seriesCtrl.text.trim());
    db.upsertGlossaryTerm(seriesId: sid, sourceTerm: src, targetTerm: dst, isLocked: _lockNew);
    _srcCtrl.clear();
    _dstCtrl.clear();
    setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final db = ref.watch(localDbProvider);
    final sid = db.ensureSeries(_seriesCtrl.text.trim().isEmpty ? 'Return of Mount Hua' : _seriesCtrl.text.trim());
    final terms = db.listGlossary(sid);

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        TextField(
          controller: _seriesCtrl,
          decoration: const InputDecoration(labelText: 'Aktif Seri Sözlüğü', border: OutlineInputBorder(), isDense: true),
          onChanged: (_) => setState(() {}),
        ),
        const SizedBox(height: 10),
        Row(
          children: [
            Expanded(
              child: TextField(
                controller: _srcCtrl,
                decoration: const InputDecoration(labelText: 'Kaynak Terim', border: OutlineInputBorder(), isDense: true),
              ),
            ),
            const SizedBox(width: 8),
            Expanded(
              child: TextField(
                controller: _dstCtrl,
                decoration: const InputDecoration(labelText: 'Türkçe Karşılık', border: OutlineInputBorder(), isDense: true),
              ),
            ),
          ],
        ),
        const SizedBox(height: 6),
        Row(
          children: [
            Checkbox(value: _lockNew, onChanged: (v) => setState(() => _lockNew = v ?? true)),
            const Text('Kilitli Guard Terimi'),
            const Spacer(),
            FilledButton.icon(onPressed: _addTerm, icon: const Icon(Icons.add), label: const Text('Terim Ekle')),
          ],
        ),
        const Divider(),
        for (final t in terms)
          Card(
            child: ListTile(
              dense: true,
              title: Text('${t.sourceTerm} -> ${t.targetTerm}'),
              subtitle: Text(t.isLocked ? 'Kilitli (Deterministik Guard Aktif)' : 'Otomatik / Serbest'),
              trailing: IconButton(
                icon: Icon(t.isLocked ? Icons.lock : Icons.lock_open, color: t.isLocked ? Colors.amber : Colors.white54),
                onPressed: () {
                  db.setGlossaryLock(t.id, !t.isLocked);
                  setState(() {});
                },
              ),
            ),
          ),
      ],
    );
  }
}
