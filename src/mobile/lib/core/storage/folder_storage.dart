/// Mobile 3-way folder storage router (App Documents, Android SAF tree, Google Drive).
library;

import 'dart:io';
import 'package:flutter/services.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';

import '../models/mobile_models.dart';
import 'google_drive_client.dart';

class FolderStorage {
  FolderStorage({
    GoogleDriveClient? driveClient,
    Future<Directory> Function()? baseDirProvider,
    MethodChannel? safChannel,
  })  : _drive = driveClient ?? GoogleDriveClient(),
        _baseDirProvider = baseDirProvider ?? getApplicationDocumentsDirectory,
        _safChannel = safChannel ?? const MethodChannel('com.wbtoon.mobile/saf');

  final GoogleDriveClient _drive;
  final Future<Directory> Function() _baseDirProvider;
  final MethodChannel _safChannel;

  Future<String?> pickSafFolder() async {
    try {
      return await _safChannel.invokeMethod<String>('pickTree');
    } on MissingPluginException {
      return null;
    }
  }

  Future<String> savePageBytes({
    required MobileAiConfig config,
    required String relativeKey,
    required Uint8List bytes,
    String mimeType = 'image/png',
  }) async {
    final cleanKey = _sanitizeRelativeKey(relativeKey);

    switch (config.storageTarget) {
      case MobileStorageTarget.googleDriveFolder:
        if (config.googleDriveAccessToken.trim().isNotEmpty) {
          return _drive.uploadFile(
            accessToken: config.googleDriveAccessToken,
            fileName: p.basename(cleanKey),
            bytes: bytes,
            mimeType: mimeType,
            folderId: config.googleDriveFolderId,
          );
        }
        return _saveToAppDocuments(cleanKey, bytes);

      case MobileStorageTarget.androidSafFolder:
        if (config.safTreeUri != null && config.safTreeUri!.isNotEmpty) {
          try {
            final uri = await _safChannel.invokeMethod<String>('writeDocument', {
              'treeUri': config.safTreeUri,
              'relativePath': cleanKey,
              'mimeType': mimeType,
              'bytes': bytes,
            });
            if (uri != null && uri.isNotEmpty) {
              return uri;
            }
          } on MissingPluginException {
            // Fallback to local app documents on desktop widget tests.
          }
        }
        return _saveToAppDocuments(cleanKey, bytes);

      case MobileStorageTarget.appDocuments:
        return _saveToAppDocuments(cleanKey, bytes);
    }
  }

  Future<String> _saveToAppDocuments(String cleanKey, Uint8List bytes) async {
    final root = await _baseDirProvider();
    final targetPath = p.normalize(p.join(root.path, 'wbtoon_storage', cleanKey));
    final rootCanonical = p.normalize(p.join(root.path, 'wbtoon_storage'));
    if (!p.isWithin(rootCanonical, targetPath)) {
      throw ArgumentError('Unsafe storage relative path: $cleanKey');
    }
    final outFile = File(targetPath);
    await outFile.parent.create(recursive: true);
    await outFile.writeAsBytes(bytes, flush: true);
    return 'local://${outFile.path}';
  }

  static String _sanitizeRelativeKey(String raw) {
    final normalized = raw.replaceAll('\\', '/').replaceAll('..', '');
    final segments = normalized
        .split('/')
        .where((s) => s.trim().isNotEmpty && s != '.' && s != '..')
        .toList();
    if (segments.isEmpty) {
      return 'page_${DateTime.now().millisecondsSinceEpoch}.png';
    }
    return segments.join('/');
  }
}
