import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:wbtoon_mobile/core/state/mobile_providers.dart';
import 'package:wbtoon_mobile/core/storage/local_db.dart';
import 'package:wbtoon_mobile/main.dart';

void main() {
  testWidgets('WbtoonMobileApp renders 60-30-10 task onboarding, back navigation, and 5 tabs', (tester) async {
    final db = LocalDb.openInMemory();
    addTearDown(db.dispose);

    await tester.pumpWidget(
      ProviderScope(
        overrides: [localDbProvider.overrideWithValue(db)],
        child: const WbtoonMobileApp(),
      ),
    );

    expect(find.text('NE YAPMAK İSTİYORSUN?'), findsOneWidget);
    expect(find.textContaining('Direct'), findsWidgets);

    // Navigate to Tarayıcı tab and check contextual back button appears
    await tester.tap(find.text('Tarayıcı'));
    await tester.pumpAndSettle();
    expect(find.text('Seri Bölümlerini Kuyruğa Ekle'), findsOneWidget);
    expect(find.byIcon(Icons.arrow_back), findsOneWidget);

    // Tap Back returns to Okuyucu tab
    await tester.tap(find.byIcon(Icons.arrow_back));
    await tester.pumpAndSettle();
    expect(find.text('NE YAPMAK İSTİYORSUN?'), findsOneWidget);

    // Navigate to Ayarlar tab and switch to Server mode
    await tester.tap(find.text('Ayarlar'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Server (.NET API)'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Wbtoon Backend URL'), findsOneWidget);
  });
}
