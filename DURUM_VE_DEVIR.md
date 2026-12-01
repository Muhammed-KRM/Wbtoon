# 📌 Wbtoon — Canlı Proje Durumu ve Bilgisayarlar Arası Yapay Zeka Devir Raporu (`DURUM_VE_DEVIR.md`)

> [!IMPORTANT]
> **YAPAY ZEKA AJANI İÇİN ZORUNLU BAŞLANGIÇ TALİMATI:**
> 1. Yeni sohbete/oturuma başlar başlamaz `git status -s` ve `git log -5 --oneline --date=iso` çalıştırıp reponun bu dokümanla birebir eşleştiğini doğrula.
> 2. Ana mimari anayasası olan `docs/DOK4_ADIM_ADIM_GELISTIRME_PLANI.md` kurallarına (parça parça kodlama, zorunlu unit test, DB log, subagent branch/model/merge disiplini) uy.
> 3. Hiçbir dosyada makineye özel mutlak yol kullanma; daima repo-göreceli yol kullan.

## 1. Aktif Devir Kimliği
| Alan | Değer |
| :--- | :--- |
| **Devir Numarası** | **`#007`** (Faz 5.5 Tamamlandı — 60-30-10 Retro-Webtoon Köşeli Tasarım Dili, RemixIcon İkon Rayı & Görev-Odaklı UX Revizyonu) |
| **Son Güncelleme (ISO-8601)** | `2026-12-01T16:56:00+03:00` |
| **Ortam / Donanım** | `Windows`, `NVIDIA GeForce GTX 1650 (4096 MiB)`, `15.9 GB RAM`, `.NET 10.0.403`, `Python 3.12.16 (.venv)`, `ONNX Runtime 1.24.4 CUDA`, `Angular 22.3 / Node v26.13.0`, `Flutter 3.50.1 / Dart 3.14.0`, `Rust/Cargo 1.100.1`, `adb 37.0.3`, `Docker 29.8.1` |
| **Aktif Test / Kalite Kapısı** | `.NET UnitTests: 28/28 PASS` \| `.NET IntegrationTests: 5/5 PASS` \| `Python ruff: 0 Error` \| `Python pytest: 30/30 PASS` \| `TS universal-capture Vitest: 4/4 PASS` \| `Angular Vitest: 9/9 PASS` \| `Flutter test: 6/6 PASS` \| `Rust cargo test: 4/4 PASS` \| **Toplam: 86/86 Test PASS** |
| **Aktif Branch / Uzak Repo** | `main` (`https://github.com/Muhammed-KRM/Wbtoon.git`) |

## 2. Tamamlanan İşler Geçmişi (`Devir #007 .. #001`)
- ✅ **Devir #007 (Faz 5.5 — 60-30-10 Retro-Webtoon Keskin Tasarım & Görev-Odaklı UX Revizyonu):**
  - **60-30-10 Renk & Sıfır-Adacık (`0px`) Sistemi:** `src/web-desktop/src/styles.css` ile %60 manga kağıdı kremi (`#EFECE4`/`#F7F4EC`), %30 kömür siyahı chrome (`#181816`) & taş grisi araç şeritleri (`#E2DDD2`) + `2px solid #141413` kenetli panel sınırları ve %10 Webtoon mühür kırmızısı (`#D9381E`) + yeşil (`#008A42`) standardı kuruldu; yüzen yuvarlak adacıklar kaldırıldı.
  - **RemixIcon Kare İkon Çubuğu & `0ms` Tooltip:** `remixicon@^4.9.1` ile sol masaüstü kare ikon rayı / mobil başparmak alt şeridi, fare üzerine gelince gecikmesiz `[data-tip]` etiketi ve alt durum çubuğu (`KOMUT: ...`) eklendi.
  - **Görev-Odaklı UX & Geri Navigasyon:** `NavigationFlowService` (`[ ← GERİ ]` + breadcrumb), `/home` ilk giriş görev merkezi (`HomeHubComponent`), `/studio` Progressive Disclosure + sonuç sonrası okuyucuya geçiş, `/reader` içinde seri içi Önceki/Sonraki bölüm navigasyonu, ve `src/mobile` Flutter uygulamasının aynı `60-30-10` + `BorderRadius.zero` temasına senkronizasyonu tamamlandı.
- ✅ **Devir #006 (Faz 5 — Evrensel Gömülü Tarayıcı, DOM Y-Ekseni Sıralama & Tek/Çoklu Bölüm Kuyruğu):** (`38978ce`).
  - **Faz 5.1 (`src/packages/universal-capture/`):** 8 modüllü paylaşılan TypeScript çekirdeği (`safety-guard.ts`, `image-filter.ts`, `dom-ranker.ts`, `network-hook.ts`, `scroll-stitcher.ts`, `chapter-link-detector.ts`, `element-picker.ts`, `index.ts`), `esbuild` ile `12.8kb` tek IIFE paketi (`dist/universal-capture.iife.js`) ve `4/4 Vitest` testi (`tests/dom-ranker.spec.ts`, `tests/chapter-detector.spec.ts` — ters sıradaki CDN lazy-load görsellerin doğru Y sırasına dizilmesi + CAPTCHA/Turnstile algılandığında anında durma).
  - **Faz 5.2 (`src/mobile/` Uygulama İçi Tarayıcı):** Android `WebViewImageInterceptor.kt` (`shouldInterceptRequest` + `WbtoonAndroid` JS köprüsü + `universal-capture.iife.js`), iOS `WKWebViewBridge.swift` (`WKUserScript`), Flutter `MobileBrowserScreen` (`Google` varsayılan açılış, tek/çoklu bölüm kuyruğu, öğe seçici, CAPTCHA/Paywall durdurma uyarısı) ve `MainActivity.kt` + 5 sekmeli navigasyon (`widget_test` PASS).
  - **Faz 5.3 (`src/web-desktop/` + `src-tauri/` Masaüstü Tarayıcı & Güvenli Yerel FS):** Angular `BrowserWorkspaceComponent` (`/browser` rotası, Google açılış, `GlossaryQueueService` toplu indirme kuyruğu bağlantısı) + Rust `wbtoon_desktop` (`Cargo.toml`, `tauri.conf.json`, `webview_interceptor.rs` payload sıraya alma & safety-guard durdurma, `local_fs.rs` path-traversal engelli SHA-256 dosya yazıcı — `cargo test: 4/4 PASS`).
- ✅ **Devir #005 (Faz 4 — Flutter 3.50.1 Mobil MVP: Sunucusuz Telefon Modu `Direct Mode` & `Server Mode`):** (`9d4f853`).
  - **Araç Kurulumları:** `Flutter 3.50.1 Stable (Dart 3.14.0)`, `Google.PlatformTools (adb 37.0.3)`, `Rustlang.Rustup (cargo 1.100.1)` kuruldu; Faz 3.4 konuşma balonu ince kalınlık (`wght=580`) ayarı canlı görselle doğrulandı (`e010a1e`).
  - **Faz 4.1 (`src/mobile/` Çekirdek & Depolama):** `SecretMasker` (`sk-`/`AIza`/`Bearer` maskeleme), `LocalDb` (`sqlite3` WAL modu, seri, bölüm, sözlük, SHA-256 önbellek ve `local_diagnostic_logs` JSON dışa aktarma), `CbzArchiveLoader`, `FolderStorage` (Uygulama Klasörü / `SafFolderWriter.kt` / `GoogleDriveClient`), debug-özel `network_security_config.xml`.
  - **Faz 4.2 (`Direct Mode` & `Server Mode` Arka Uçları):** `ITranslationBackend`, `DirectLlmClient` (OpenAI/Proxy/Gemini, `<think>` temizliği, kilitli sözlük + ünsüz yumuşaması guard'ı, tek çağrı `styleHint` & `glossaryCandidates`), `MobileOcrAndStyle` (`ML Kit v2` + filigran koruma + piksel stil analizörü), `MobileInpainterAndTypesetter` (`OnnxMobileInpainter.kt`/`.swift` + Flutter Canvas Türkçe bundled font dizgi), `DirectModeBackend`, `ServerModeBackend`.
  - **Faz 4.3 (UI & Canlı Doğrulama):** `WebtoonReaderScreen` (`InteractiveViewer` + `scrollCacheExtent` + `.cbz`/görsel + katman inceleme), `MobileLibraryScreen`, `MobileGlossaryScreen`, `MobileSettingsScreen` (Direct/Server + 6 Aşama + Gemini 4 / 3.8 Flash ön-ayarı + teşhis logları), `main.dart` (`runZonedGuarded`), canlı Antigravity Proxy (`gemini-3.8-flash-tiered`) Dart E2E testi (`LIVE_DIRECT_OK`).
- ✅ **Devir #004 (Faz 3 — Akıllı Sözlük, 3-Yönlü Depolama, Heartbeat Kuyruk ve Stil/Font Klonlama):**
  - **Faz 3.1 (`src/backend/` — Seri Kelime Havuzu & Guard):** `Phase3WorkflowAndGlossarySchema` EF Core migration'ı (`pgvector(384)`, `LastHeartbeatAt`, `DownloadQueueItems` alanları), `GlossaryRetrievalService` (exact + trigram + `pgvector` RRF hibrit sıralama, CRUD, JSON import/export), `DeterministicGlossaryGuard` (kilitli terim + Türkçe ünsüz yumuşaması denetimi), `UnifiedLlmClient` tek-çağrıda `styleHint` ve `glossaryCandidates` çıkarımı, `SeriesController` (`/api/v1/series`).
  - **Faz 3.2 (`src/backend/` — 3-Yönlü Stream Depolama):** `MinioR2StorageProvider` (`Minio 6.*` S3 stream yükleme/okuma), `GoogleDriveStorageProvider` (multipart stream yükleme + `alt=media` okuma), `StorageRouter` (`LocalFolder` / `CloudR2Minio` / `GoogleDrive` + güvenli okuma yönlendirmesi).
  - **Faz 3.3 (`src/backend/` & `Wbtoon.Worker`):** `PipelineStateTracker` + `ZombieJobRecoveryService` (`15sn PeriodicTimer` + Redis/DB heartbeat + otomatik kurtarma), `ConsumerFailureGuard` (`ChangeTracker.Clear()`), `MassTransitSetup` (`RabbitMQ 5675` exponential retry), `ChapterTranslateConsumer`, `GlossaryExtractConsumer`, `StorageSyncConsumer`, `BatchDownloadOrchestrator`, `JobsController`, `DownloadsController`.
  - **Faz 3.4 (`src/ai-worker/` — Birebir Tipografi & Stil Klonlama):** `TextStyleAttributes` şeması, 14 adet Türkçe (`ğĞüÜşŞıİöÖçÇ`) doğrulanmış SIL OFL font (`wbtoon_ai/fonts/` — `Kanit-Black` & `Anton-Regular` eklendi), `StyleAnalyzer` (`style_analyzer.py`: LAB K-Means `fg_rgb`, dış hatlı SFX kontur kalınlığı `3..6px`, tam genişlik kontur sınıflandırma, parlamasız net `#FFFFFF` `system_window`, anti-aliasing arındırılmış `(p50+p75)/cap_height` ağırlık ölçümü), `detector.py` koyu kutu satır birleştirme düzeltmesi, `FontMatcher` (`font_matcher.py`: 8 arketip + FreeType değişken `wght` eksen aktivasyonu), `style_renderer.py` (`2x RGBA` kontur/degrade/gölge/açılı döndürme), `inpainter.py` baloncuksuz (`free_text_or_sfx`) kontur + harf iskeleti koruyucu silme, `TurkishTypesetter` balonsuz/balon içi genişlemeli boyutlandırma.
  - **Angular 22.3 UI (`src/web-desktop/`):** `GlossaryQueueService`, `GlossaryComponent` (Sözlük + 3-Yönlü Depolama), `QueueComponent` (Heartbeat + Zombi Kurtarma + İndirme Kuyruğu), `WebtoonViewerComponent` stil rozetleri (`Konteyner`, `Arketip`, `Ağırlık`, `Renk/Kontur` kutucuğu, `Açı°`).
  - **Canlı Çok-Stilli + Sözlüklü + MinIO E2E Doğrulaması (*Return of Mount Hua Ch. 101*):** `CloudR2Minio` (`s3://...`) üzerinde normal ağırlıklı (`wght=420`) 1. konuşma balonu, kırmızı `#DC1E28` kalın `Rubik Black` bağırma balonu, arka plan parlamasız saf `#FFFFFF` birleşik tek-ölçekli `[SİSTEM]` penceresi ve çizimi koruyarak tam aksiyon boyutunda basılan `"KILIÇ Çİ PATLAMASI!"` (`Kanit-Black` + siyah kontur) doğrulandı.
- ✅ **Devir #003 (Faz 2):** `HybridInpainter`, `TurkishTypesetter`, FastAPI `server.py` (`5305`), `PageTranslationService`, `TranslateController`, `PipelineHub`, `Angular 22.3` stüdyo/okuyucu ve *Crazy Demon Ch. 222* canlı testi (`399028e` / `cdfd642`).
- ✅ **Devir #002 (Faz 1):** `DiagnosticLogEngine`, 6-aşamalı şifreli AI ayarları, `UnifiedLlmClient`, Python Vision Çekirdeği (`2844bfc`).
- ✅ **Devir #001 (Faz 0):** Çakışmasız Docker (`5435/6382/5675/9020`), `.\baslat.bat` / `.\durdur.bat`, canlı model doğrulamaları (`fec3cd6`).

## 3. Bilinen Açık Sorunlar & İleriki Faz Notları
- `onnxruntime-gpu` Windows CUDA 12 wheel uyumu için `>=1.20.0,<1.25.0` (`1.24.4`) olarak sabitlenmiştir.
- Faz 4–5 (Mobil & Masaüstü) öncesinde `adb`, `Flutter 3.50` ve `Rust/Cargo` kurulacaktır.
- Hedef sitelerin Cloudflare WAF arkasında olması sebebiyle sunucu tarafı doğrudan HTTP çekimi yerine Faz 5'te planlanan gömülü WebView / ekran yakalama mimarisi kullanılacaktır.

## 4. Aktif Sistem Konfigürasyonu & Port Haritası
- Angular UI (`4400`), .NET 10 Backend API (`5301`), Python 3.12 AI Worker (`5305`), Postgres (`5435`), Redis (`6382`), RabbitMQ (`5675` / UI `15675`), MinIO (`9020` / UI `9021`), Antigravity Proxy (`8045`), Android USB (`adb reverse tcp:5301 tcp:5301`).
- Başlatma: `.\baslat.bat` | Güvenli durdurma: `.\durdur.bat` | Tüm test/kalite kapısı: `powershell -ExecutionPolicy Bypass -File infra\scripts\quality-gate.ps1`.

## 5. Sıradaki İlk İş
- **Faz 6 — Bağımsız Yüzen Ekran Çevirici (`Bubble Translate` & `WGC` Overlay):**
  1. **Faz 6.1:** Android Yüzen Balon (`BubbleOverlayService.kt` + `MediaProjectionCapture.kt`, Android 14+ uyumlu).
  2. **Faz 6.2:** Windows Bağımsız Ekran Çevirici (`wgc_capture.rs` + tıklama-geçiren `transparent_overlay.rs`).
  3. **Faz 6.3:** iOS Karşılıkları (`SafariWebExtension` + `ShareExtension`) ve `ServerModeBackend` geçiş testi.
