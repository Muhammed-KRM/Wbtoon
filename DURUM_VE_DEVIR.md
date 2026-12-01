# 📌 Wbtoon — Canlı Proje Durumu ve Bilgisayarlar Arası Yapay Zeka Devir Raporu (`DURUM_VE_DEVIR.md`)

> [!IMPORTANT]
> **YAPAY ZEKA AJANI İÇİN ZORUNLU BAŞLANGIÇ TALİMATI:**
> 1. Yeni sohbete/oturuma başlar başlamaz `git status -s` ve `git log -5 --oneline --date=iso` çalıştırıp reponun bu dokümanla birebir eşleştiğini doğrula.
> 2. Ana mimari anayasası olan `docs/DOK4_ADIM_ADIM_GELISTIRME_PLANI.md` kurallarına (parça parça kodlama, zorunlu unit test, DB log, subagent branch/model/merge disiplini) uy.
> 3. Hiçbir dosyada makineye özel mutlak yol kullanma; daima repo-göreceli yol kullan.

## 1. Aktif Devir Kimliği
| Alan | Değer |
| :--- | :--- |
| **Devir Numarası** | **`#004`** (Faz 3 Tamamlandı — Akıllı Seri Sözlüğü & Guard, 3-Yönlü Stream Depolama, 15sn Heartbeat/Zombi Kurtarma/Kuyruk, Birebir Yazı Stili/Renk/Kontur/Baloncuksuz Klonlama & Angular 22.3 Arayüzü) |
| **Son Güncelleme (ISO-8601)** | `2026-12-01T15:35:00+03:00` |
| **Ortam / Donanım** | `Windows`, `NVIDIA GeForce GTX 1650 (4096 MiB)`, `15.9 GB RAM`, `.NET 10.0.403`, `Python 3.12.16 (.venv)`, `ONNX Runtime 1.24.4 CUDA`, `Angular 22.3 / Node v26.13.0`, `Docker 29.8.1` |
| **Aktif Test / Kalite Kapısı** | `.NET UnitTests: 28/28 PASS` \| `.NET IntegrationTests (Postgres 5435 + MinIO 9020): 5/5 PASS` \| `Python ruff: 0 Error` \| `Python pytest: 30/30 PASS` \| `Angular 22.3 Vitest: 7/7 PASS` \| `Angular 22.3 Build: PASS` \| **Toplam: 70/70 Test PASS** |
| **Aktif Branch / Uzak Repo** | `main` (`https://github.com/Muhammed-KRM/Wbtoon.git`) |

## 2. Tamamlanan İşler Geçmişi (`Devir #004 .. #001`)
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
- **Faz 4 — Mobil Uygulama MVP (`Flutter 3.50`): Sunucusuz Bağımsız Telefon Modu (`Direct Mode`):**
  1. **Faz 4.1:** `ITranslationBackend`, `Drift` yerel SQLite WAL, Android `SafFolderWriter.kt` ve `network_security_config.xml` (Debug).
  2. **Faz 4.2:** `DirectModeBackend` (`Google ML Kit v2` + `onnxruntime-android` INT8 LaMa + `direct_llm_client.dart` + Flutter stil klonlamalı typesetter).
  3. **Faz 4.3:** `120 fps` sıfır-OOM dikey okuyucu (`ListView.builder`) ve mobil 6 aşamalı model ayar ekranı.
