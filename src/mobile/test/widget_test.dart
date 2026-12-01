import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:wbtoon_mobile/core/state/mobile_providers.dart';
import 'package:wbtoon_mobile/core/storage/local_db.dart';
import 'package:wbtoon_mobile/main.dart';

void main() {
  testWidgets('WbtoonMobileApp switches tabs and toggles Direct vs Server mode', (tester) async {
    final db = LocalDb.openInMemory();
    addTearDown(db.dispose);

    await tester.pumpWidget(
      ProviderScope(
        overrides: [localDbProvider.overrideWithValue(db)],
        child: const WbtoonMobileApp(),
      ),
    );

    expect(find.text('Wbtoon Studio'), findsOneWidget);
    expect(find.textContaining('Direct'), findsWidgets);

    // Navigate to Tarayıcı tab
    await tester.tap(find.text('Tarayıcı'));
    await tester.pumpAndSettle();
    expect(find.text('Seri Bölümlerini Kuyruğa Ekle'), findsOneWidget);

    // Navigate to Sözlük tab
    await tester.tap(find.text('Sözlük'));
    await tester.pumpAndSettle();
    expect(find.text('Terim Ekle'), findsOneWidget);

    // Navigate to Kitaplık tab
    await tester.tap(find.text('Kitaplık'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Depolama Hedefi'), findsOneWidget);

    // Navigate to Ayarlar tab and switch to Server mode
    await tester.tap(find.text('Ayarlar'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Server (.NET API)'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Wbtoon Backend URL'), findsOneWidget);
  });
}
