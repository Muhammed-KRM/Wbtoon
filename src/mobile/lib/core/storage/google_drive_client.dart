/// Direct Google Drive multipart upload & download client for mobile Direct Mode.
library;

import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';

class GoogleDriveClient {
  GoogleDriveClient({Dio? dio})
      : _dio = dio ??
            Dio(BaseOptions(
              connectTimeout: const Duration(seconds: 20),
              receiveTimeout: const Duration(seconds: 40),
            ));

  final Dio _dio;

  Future<String> uploadFile({
    required String accessToken,
    required String fileName,
    required Uint8List bytes,
    String mimeType = 'image/png',
    String? folderId,
  }) async {
    if (accessToken.trim().isEmpty) {
      throw StateError('Google Drive erişim tokenı girilmedi.');
    }
    final metadata = <String, dynamic>{'name': fileName};
    if (folderId != null && folderId.trim().isNotEmpty) {
      metadata['parents'] = [folderId.trim()];
    }

    const boundary = 'wbtoon_drive_boundary_7f3b';
    final bodyBuilder = BytesBuilder(copy: false);
    bodyBuilder.add(utf8.encode(
      '--$boundary\r\n'
      'Content-Type: application/json; charset=UTF-8\r\n\r\n'
      '${jsonEncode(metadata)}\r\n'
      '--$boundary\r\n'
      'Content-Type: $mimeType\r\n\r\n',
    ));
    bodyBuilder.add(bytes);
    bodyBuilder.add(utf8.encode('\r\n--$boundary--\r\n'));

    final resp = await _dio.post<Map<String, dynamic>>(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name',
      data: Stream.fromIterable([bodyBuilder.takeBytes()]),
      options: Options(
        headers: {
          'Authorization': 'Bearer ${accessToken.trim()}',
          'Content-Type': 'multipart/related; boundary=$boundary',
        },
      ),
    );
    final fileId = resp.data?['id']?.toString();
    if (fileId == null || fileId.isEmpty) {
      throw StateError('Google Drive dosya kimliği döndürmedi.');
    }
    return 'gdrive://$fileId';
  }

  Future<Uint8List> downloadFile({
    required String accessToken,
    required String gdriveUri,
  }) async {
    final fileId = gdriveUri.replaceFirst('gdrive://', '').trim();
    final resp = await _dio.get<List<int>>(
      'https://www.googleapis.com/drive/v3/files/$fileId?alt=media',
      options: Options(
        responseType: ResponseType.bytes,
        headers: {'Authorization': 'Bearer ${accessToken.trim()}'},
      ),
    );
    return Uint8List.fromList(resp.data ?? const <int>[]);
  }
}
