/// Masks API keys, Bearer tokens, and secret JSON fields before persistence.
library;

class SecretMasker {
  SecretMasker._();

  static final RegExp _skRegex = RegExp(r'sk-[A-Za-z0-9_\-]{6,}');
  static final RegExp _aizaRegex = RegExp(r'AIza[0-9A-Za-z_\-]{10,}');
  static final RegExp _bearerRegex = RegExp(
    r'Bearer\s+[A-Za-z0-9\-._~+/]+=*',
    caseSensitive: false,
  );
  static final RegExp _kvSecretRegex = RegExp(
    r'"?(apiKey|api_key|token|access_token|secret|password|authorization)"?\s*[:=]\s*"?([^"\s,}]+)"?',
    caseSensitive: false,
  );

  static String maskText(String? input) {
    if (input == null || input.isEmpty) {
      return '';
    }
    var out = input;
    out = out.replaceAllMapped(_skRegex, (m) {
      final raw = m.group(0)!;
      final prefix = raw.length >= 6 ? raw.substring(0, 6) : 'sk-';
      return '$prefix***MASKED***';
    });
    out = out.replaceAllMapped(_aizaRegex, (_) => 'AIza***MASKED***');
    out = out.replaceAllMapped(_bearerRegex, (_) => 'Bearer ***MASKED***');
    out = out.replaceAllMapped(_kvSecretRegex, (m) {
      final key = m.group(1)!;
      return '"$key":"***MASKED***"';
    });
    return out;
  }
}
