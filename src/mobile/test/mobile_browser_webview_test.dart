import 'dart:convert';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:wbtoon_mobile/features/browser/mobile_browser_screen.dart';

void main() {
  const channel = MethodChannel('com.wbtoon.mobile/browser');

  tearDown(() {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(channel, null);
  });

  testWidgets('MobileBrowserScreen navigates, captures Y-ranked strips, and halts cleanly on safety_blocked', (tester) async {
    var payloadJson = jsonEncode({
      'type': 'strips_captured',
      'pageUrl': 'https://example.com/ch-1',
      'safety': {'blocked': false, 'reason': 'none', 'detail': 'ok'},
      'strips': [
        {'orderIndex': 0, 'src': 'https://cdn.example.com/1.png'},
        {'orderIndex': 1, 'src': 'https://cdn.example.com/2.png'},
      ],
    });

    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(
      channel,
      (call) async {
        if (call.method == 'loadUrl') {
          return (call.arguments as Map)['url']?.toString();
        }
        if (call.method == 'triggerCapture') {
          return true;
        }
        if (call.method == 'getLastPayload') {
          return payloadJson;
        }
        return null;
      },
    );

    await tester.pumpWidget(const MaterialApp(home: Scaffold(body: MobileBrowserScreen())));

    await tester.enterText(find.byType(TextField).first, 'https://example.com/ch-1');
    await tester.tap(find.text('Git'));
    await tester.pump();

    expect(find.textContaining('Native WebView açık: https://example.com/ch-1'), findsOneWidget);

    await tester.tap(find.text('Bu Bölümü Yakala & Çevir'));
    await tester.pump();
    expect(find.textContaining('Yakalanan panel: 2'), findsOneWidget);

    payloadJson = jsonEncode({
      'type': 'safety_blocked',
      'pageUrl': 'https://example.com/challenge',
      'safety': {'blocked': true, 'reason': 'captcha', 'detail': 'Cloudflare Turnstile tespit edildi'},
      'strips': [],
    });

    await tester.tap(find.text('Bu Bölümü Yakala & Çevir'));
    await tester.pump();
    expect(find.text('Güvenlik / Doğrulama Kapısı Algılandı'), findsOneWidget);
    expect(find.text('Cloudflare Turnstile tespit edildi'), findsOneWidget);
  });
}
