/// Wbtoon Flutter mobile entry point with 60-30-10 Retro-Webtoon sharp Dark & Paper themes.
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

final mobileThemeModeNotifier = ValueNotifier<ThemeMode>(ThemeMode.dark);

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

  // 60-30-10 Light Paper Palette
  static const _paper60 = Color(0xFFEFECE4);
  static const _surfaceLight = Color(0xFFF7F4EC);
  static const _inkLight = Color(0xFF141413);
  static const _chrome30 = Color(0xFF181816);
  static const _stoneLight = Color(0xFFE2DDD2);
  static const _vermilionLight = Color(0xFFD9381E);

  // 60-30-10 Retro Dark Sumi Palette
  static const _obsidian60 = Color(0xFF121210);
  static const _surfaceDark = Color(0xFF1A1917);
  static const _inkDark = Color(0xFFF0ECE1);
  static const _chromeDark = Color(0xFF0B0B0A);
  static const _stoneDark = Color(0xFF252420);
  static const _borderDark = Color(0xFF524E46);
  static const _vermilionDark = Color(0xFFE04328);

  static ThemeData _buildRetroTheme({required bool isDark}) {
    final bg60 = isDark ? _obsidian60 : _paper60;
    final surf60 = isDark ? _surfaceDark : _surfaceLight;
    final ink = isDark ? _inkDark : _inkLight;
    final chrome30 = isDark ? _chromeDark : _chrome30;
    final stone30 = isDark ? _stoneDark : _stoneLight;
    final borderCol = isDark ? _borderDark : _inkLight;
    final accent10 = isDark ? _vermilionDark : _vermilionLight;
    final inputFill = isDark ? const Color(0xFF10100E) : Colors.white;

    final baseTheme = ThemeData(
      useMaterial3: true,
      brightness: isDark ? Brightness.dark : Brightness.light,
      scaffoldBackgroundColor: bg60,
      colorScheme: isDark
          ? ColorScheme.dark(
              primary: accent10,
              onPrimary: Colors.white,
              secondary: stone30,
              onSecondary: ink,
              surface: surf60,
              onSurface: ink,
            )
          : ColorScheme.light(
              primary: accent10,
              onPrimary: Colors.white,
              secondary: chrome30,
              onSecondary: surf60,
              surface: surf60,
              onSurface: ink,
            ),
    );

    final sharpBorder = BorderSide(color: borderCol, width: 2);
    final zeroShape = RoundedRectangleBorder(borderRadius: BorderRadius.zero, side: sharpBorder);

    return baseTheme.copyWith(
      appBarTheme: AppBarTheme(
        backgroundColor: chrome30,
        foregroundColor: _inkDark,
        elevation: 0,
        shape: Border(bottom: sharpBorder),
      ),
      cardTheme: CardThemeData(
        color: surf60,
        elevation: 0,
        margin: const EdgeInsets.symmetric(vertical: 4),
        shape: zeroShape,
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: inputFill,
        border: OutlineInputBorder(borderRadius: BorderRadius.zero, borderSide: sharpBorder),
        enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.zero, borderSide: sharpBorder),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.zero,
          borderSide: BorderSide(color: accent10, width: 2),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: accent10,
          foregroundColor: Colors.white,
          shape: zeroShape,
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          backgroundColor: stone30,
          foregroundColor: ink,
          shape: zeroShape,
        ),
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: stone30,
        indicatorColor: accent10,
        indicatorShape: const RoundedRectangleBorder(borderRadius: BorderRadius.zero),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<ThemeMode>(
      valueListenable: mobileThemeModeNotifier,
      builder: (context, themeMode, _) {
        return MaterialApp(
          title: 'Wbtoon Studio',
          debugShowCheckedModeBanner: false,
          themeMode: themeMode,
          theme: _buildRetroTheme(isDark: false),
          darkTheme: _buildRetroTheme(isDark: true),
          home: const WbtoonHomeShell(),
        );
      },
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
    final isDark = Theme.of(context).brightness == Brightness.dark;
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
        actions: [
          IconButton(
            tooltip: isDark ? 'Açık Kağıt Moduna Geç' : 'Koyu Retro Moduna Geç',
            icon: Icon(isDark ? Icons.light_mode : Icons.dark_mode),
            onPressed: () {
              mobileThemeModeNotifier.value = isDark ? ThemeMode.light : ThemeMode.dark;
            },
          ),
        ],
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
