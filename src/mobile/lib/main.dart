/// Wbtoon Flutter mobile entry point with global error boundary -> LocalDiagnosticLogs.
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

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Wbtoon',
      debugShowCheckedModeBanner: false,
      theme: ThemeData.dark(useMaterial3: true).copyWith(
        colorScheme: ColorScheme.fromSeed(
          seedColor: const Color(0xFF38BDF8),
          brightness: Brightness.dark,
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
  int _index = 0;

  static const _screens = <Widget>[
    WebtoonReaderScreen(),
    MobileBrowserScreen(),
    MobileLibraryScreen(),
    MobileGlossaryScreen(),
    MobileSettingsScreen(),
  ];

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Wbtoon Studio'),
        centerTitle: false,
      ),
      body: SafeArea(child: _screens[_index]),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.chrome_reader_mode), label: 'Okuyucu'),
          NavigationDestination(icon: Icon(Icons.travel_explore), label: 'Tarayıcı'),
          NavigationDestination(icon: Icon(Icons.collections_bookmark), label: 'Kitaplık'),
          NavigationDestination(icon: Icon(Icons.menu_book), label: 'Sözlük'),
          NavigationDestination(icon: Icon(Icons.tune), label: 'Ayarlar'),
        ],
      ),
    );
  }
}
