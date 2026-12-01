# Wbtoon Studio — Privacy Policy & Gizlilik Politikası (TR / EN)

**Last Updated / Son Güncelleme:** 2026-12-01

## 1. Data Minimization & User-Controlled Storage (Veri Azaltma ve Kullanıcı Kontrollü Depolama)
- Wbtoon Studio does **not** bundle, host, index, or distribute copyrighted comics, scanlation directories, or third-party piracy sources.
- Users translate images or local archives (`.png`, `.jpg`, `.webp`, `.cbz`) they explicitly select, or pages they view inside the built-in browser where automation automatically halts on CAPTCHA/Turnstile/Paywall gates.
- Translated chapters are stored strictly where the user chooses:
  1. Local device/PC folder (`SafeLocalStorageProvider` / Android SAF)
  2. User's own S3/R2 bucket (`MinioR2StorageProvider`)
  3. User's own Google Drive folder (`GoogleDriveStorageProvider`)

## 2. API Keys & Diagnostic Logs (API Anahtarları ve Teşhis Logları)
- User-provided AI provider keys (`Gemini`, `OpenAI`, `DeepSeek`, custom proxy) are encrypted at rest via ASP.NET Core `IDataProtectionProvider` on server deployments, or stored locally in the user's device SQLite storage in `Direct Mode`.
- `SecretMasker` and `BoundedDiagnosticTracer` redact `ApiKey`, `Authorization`, `Bearer`, `Token`, and `Password` fields before persisting any trace or crash log.

## 3. Sensitive OS Permissions (Hassas İzin Beyanları)
- **`SYSTEM_ALERT_WINDOW` (Display Over Other Apps):** Used solely to show the floating `[ WB ]` quick-translate trigger and non-interactive (`FLAG_NOT_TOUCHABLE`) translated Turkish text boxes when explicitly started by the user.
- **`MediaProjection` (`FOREGROUND_SERVICE_MEDIA_PROJECTION`):** Used strictly on explicit user consent (Android 14+ per-session consent dialog) to capture a single visible screen frame when the user taps the floating trigger or enables scroll-change translation. Frames are not recorded as video or transmitted for advertising/analytics.
- **iOS Safari & Share Extensions:** Access only the visible tab images/URLs when the user taps the extension action.
