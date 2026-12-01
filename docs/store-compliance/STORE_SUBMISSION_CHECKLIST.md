# Google Play & Apple App Store Submission Checklist

## 1. Pre-Upload Automated Audit
Run from repo root on any PC:
```powershell
powershell -ExecutionPolicy Bypass -File "infra\scripts\verify-store-compliance.ps1"
```

## 2. Google Play Console (Internal Testing -> Production)
1. **Release Signing Keystore (`.jks`):**
   - Never commit `.jks` or `key.properties` to Git.
   - Generate on your release workstation: `keytool -genkey -v -keystore wbtoon-upload.jks -keyalg RSA -keysize 2048 -validity 10000 -alias wbtoon`
2. **Build Release Android App Bundle (`.aab`):**
   ```powershell
   cd src\mobile
   flutter build appbundle --release
   ```
3. **Play Console Declarations:**
   - Upload `PRIVACY_POLICY_TR_EN.md` URL to Store Listing & App Content.
   - `FOREGROUND_SERVICE_MEDIA_PROJECTION` Declaration: attach short screen recording showing the floating `[ WB ]` button translating a user-opened page after explicit consent dialog.
   - Verify `usesCleartextTraffic` is **false/absent** in `main/AndroidManifest.xml` (only enabled in `debug/res/xml/network_security_config.xml`).

## 3. Apple App Store / TestFlight (Requires macOS + Xcode)
1. Transfer/pull repo on a Mac: `git pull origin main`
2. Configure Apple Developer Team ID & App Group (`group.com.wbtoon.shared`) across `Runner`, `SafariExtension`, and `ShareExtension` targets in `src/mobile/ios/Runner.xcworkspace`.
3. Archive and upload to TestFlight:
   ```bash
   cd src/mobile
   flutter build ipa --release
   ```
