/// Wbtoon Flutter mobile entry point with 60-30-10 Retro-Webtoon sharp theme & global error guard.
library;

import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import 'core/state/mobile_providers.dart';
import 'core/storage/local_db.dart';
import 'features/browser/mobile_browser_screen.dart';
import 'features/glossary/mobile_glossary_screen.dart';
import 'features/library/mobile_library_screen.dart';
import 'features/reader/webtoon_reader_screen.dart';
import 'features/settings/mobile_settings_screen.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  LocalDb? db;
  try {
    final docs = await getApplicationDocumentsDirectory();
    db = LocalDb.openFile(p.join(docs.path, 'wbtoon_mobile.db'));
  } catch (_) {
    db = LocalDb.openInMemory();
  }

  FlutterError.onError = (details) {
    FlutterError.presentError(details);
    db?.logException(
      details.exception,
      details.stack ?? StackTrace.current,
      component: 'FlutterErrorGuard',
      method: 'onError',
    );
  };

  PlatformDispatcher.instance.onError = (error, stack) {
    db?.logException(error, stack, component: 'PlatformDispatcherGuard', method: 'onError');
    return true;
  };

  runZonedGuarded(
    () {
      runApp(
        ProviderScope(
          overrides: [
            localDbProvider.overrideWithValue(db!),
          ],
          child: const WbtoonMobileApp(),
        ),
      );
    },
    (error, stack) {
      db?.logException(error, stack, component: 'ZoneGuard', method: 'runZonedGuarded');
    },
  );
}

class WbtoonMobileApp extends StatelessWidget {
  const WbtoonMobileApp({super.key});

  static const _paper60 = Color(0xFFEFECE4);
  static const _surface60 = Color(0xFFF7F4EC);
  static const _ink = Color(0xFF141413);
  static const _chrome30 = Color(0xFF181816);
  static const _stone30 = Color(0xFFE2DDD2);
  static const _vermilion10 = Color(0xFFD9381E);

  @override
  Widget build(BuildContext context) {
    final baseTheme = ThemeData(
      useMaterial3: true,
      brightness: Brightness.light,
      scaffoldBackgroundColor: _paper60,
      colorScheme: const ColorScheme.light(
        primary: _vermilion10,
        onPrimary: Colors.white,
        secondary: _chrome30,
        onSecondary: _surface60,
        surface: _surface60,
        onSurface: _ink,
      ),
    );

    const sharpBorder = BorderSide(color: _ink, width: 2);
    const zeroShape = RoundedRectangleBorder(borderRadius: BorderRadius.zero, side: sharpBorder);

    return MaterialApp(
      title: 'Wbtoon Studio',
      debugShowCheckedModeBanner: false,
      theme: baseTheme.copyWith(
        appBarTheme: const AppBarTheme(
          backgroundColor: _chrome30,
          foregroundColor: _surface60,
          elevation: 0,
          shape: Border(bottom: sharpBorder),
        ),
        cardTheme: const CardThemeData(
          color: _surface60,
          elevation: 0,
          margin: EdgeInsets.symmetric(vertical: 4),
          shape: zeroShape,
        ),
        inputDecorationTheme: const InputDecorationTheme(
          filled: true,
          fillColor: Colors.white,
          border: OutlineInputBorder(borderRadius: BorderRadius.zero, borderSide: sharpBorder),
          enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.zero, borderSide: sharpBorder),
          focusedBorder: OutlineInputBorder(
            borderRadius: BorderRadius.zero,
            borderSide: BorderSide(color: _vermilion10, width: 2),
          ),
        ),
        filledButtonTheme: FilledButtonThemeData(
          style: FilledButton.styleFrom(
            backgroundColor: _vermilion10,
            foregroundColor: Colors.white,
            shape: zeroShape,
          ),
        ),
        outlinedButtonTheme: OutlinedButtonThemeData(
          style: OutlinedButton.styleFrom(
            backgroundColor: _stone30,
            foregroundColor: _ink,
            shape: zeroShape,
          ),
        ),
        navigationBarTheme: const NavigationBarThemeData(
          backgroundColor: _stone30,
          indicatorColor: _vermilion10,
          indicatorShape: RoundedRectangleBorder(borderRadius: BorderRadius.zero),
        ),
      ),
      home: const WbtoonHomeShell(),
    );
  }
}

class WbtoonHomeShell extends StatefulWidget {
  const WbtoonHomeShell({super.key});

  @override
  State<WbtoonHomeShell> createState() => _WbtoonHomeShellState();
}

class _WbtoonHomeShellState extends State<WbtoonHomeShell> {
  final List<int> _tabHistory = [0];

  int get _index => _tabHistory.last;

  void _selectTab(int next) {
    if (_index == next) return;
    setState(() => _tabHistory.add(next));
  }

  void _goBackTab() {
    if (_tabHistory.length <= 1) return;
    setState(() => _tabHistory.removeLast());
  }

  static const _tabTitles = <String>[
    'Wbtoon Studio • Okuyucu',
    'Wbtoon Studio • Tarayıcı',
    'Wbtoon Studio • Kitaplık',
    'Wbtoon Studio • Sözlük',
    'Wbtoon Studio • Ayarlar',
  ];

  @override
  Widget build(BuildContext context) {
    final screens = <Widget>[
      WebtoonReaderScreen(onOpenBrowser: () => _selectTab(1), onOpenLibrary: () => _selectTab(2)),
      const MobileBrowserScreen(),
      const MobileLibraryScreen(),
      const MobileGlossaryScreen(),
      const MobileSettingsScreen(),
    ];

    return Scaffold(
      appBar: AppBar(
        leading: _tabHistory.length > 1
            ? IconButton(
                tooltip: 'Önceki Sekmeye Geri Dön',
                icon: const Icon(Icons.arrow_back),
                onPressed: _goBackTab,
              )
            : null,
        title: Text(_tabTitles[_index], style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
        centerTitle: false,
      ),
      body: SafeArea(child: screens[_index]),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        labelBehavior: NavigationDestinationLabelBehavior.onlyShowSelected,
        onDestinationSelected: _selectTab,
        destinations: const [
          NavigationDestination(
            icon: Tooltip(message: 'Sayfa Yükle & Türkçe Oku', child: Icon(Icons.chrome_reader_mode)),
            label: 'Okuyucu',
          ),
          NavigationDestination(
            icon: Tooltip(message: 'Webtoon Sitelerinden Yakala', child: Icon(Icons.travel_explore)),
            label: 'Tarayıcı',
          ),
          NavigationDestination(
            icon: Tooltip(message: 'Çevrilmiş Seriler & Depo', child: Icon(Icons.collections_bookmark)),
            label: 'Kitaplık',
          ),
          NavigationDestination(
            icon: Tooltip(message: 'Seri Sözlüğü & Guard', child: Icon(Icons.menu_book)),
            label: 'Sözlük',
          ),
          NavigationDestination(
            icon: Tooltip(message: 'Direct/Server Mod & Model Ayarı', child: Icon(Icons.tune)),
            label: 'Ayarlar',
          ),
        ],
      ),
    );
  }
}
