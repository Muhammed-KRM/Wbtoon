# 📌 Wbtoon — Canlı Proje Durumu ve Bilgisayarlar Arası Yapay Zeka Devir Raporu (`DURUM_VE_DEVIR.md`)

> [!IMPORTANT]
> **YAPAY ZEKA AJANI İÇİN ZORUNLU BAŞLANGIÇ TALİMATI:**
> 1. Yeni sohbete/oturuma başlar başlamaz `git status -s` ve `git log -5 --oneline --date=iso` çalıştırıp reponun bu dokümanla birebir eşleştiğini doğrula.
> 2. Ana mimari anayasası olan `docs/DOK4_ADIM_ADIM_GELISTIRME_PLANI.md` kurallarına (parça parça kodlama, zorunlu unit test, DB log, subagent branch/model/merge disiplini) uy.
> 3. Hiçbir dosyada makineye özel mutlak yol kullanma; daima repo-göreceli yol kullan.

## 1. Aktif Devir Kimliği
| Alan | Değer |
| :--- | :--- |
| **Devir Numarası** | **`#003`** (Faz 2 Tamamlandı — Uçtan Uca Sayfa Çeviri MVP, Hibrit Inpaint & Türkçe Dizgi, `.NET 10` Çeviri Orkestratörü ve `Angular 22.3` Web Stüdyosu) |
| **Son Güncelleme (ISO-8601)** | `2026-12-01T14:06:00+03:00` |
| **Ortam / Donanım** | `Windows`, `NVIDIA GeForce GTX 1650 (4096 MiB)`, `15.9 GB RAM`, `.NET 10.0.403`, `Python 3.12.16 (.venv)`, `ONNX Runtime 1.24.4 CUDA`, `Angular 22.3 / Node v26.13.0`, `Docker 29.8.1` |
| **Aktif Test / Kalite Kapısı** | `.NET UnitTests: 24/24 PASS` \| `.NET IntegrationTests (Postgres 5435): 3/3 PASS` \| `Python ruff: 0 Error` \| `Python pytest: 21/21 PASS` \| `Angular 22.3 Vitest: 5/5 PASS` \| `Angular 22.3 Build: PASS` \| **Toplam: 53/53 Test PASS** |
| **Aktif Branch / Uzak Repo** | `main` (`https://github.com/Muhammed-KRM/Wbtoon.git`) |

## 2. Tamamlanan İşler Geçmişi (`Devir #003 .. #001`)
- ✅ **Devir #003 (Faz 2 — Uçtan Uca Sayfa Çeviri MVP):**
  - **Faz 2.1 (`src/ai-worker/`):** `HybridInpainter` (`<2 ms` düz-balon dolgu + ONNX LaMa 512 / çok-ölçekli OpenCV onarımı), `TurkishTypesetter` (Türkçe glyph `.ttf` çözümleme `ğĞüÜşŞıİöÖçÇ`, ikili arama font boyutu `10..42`, kelime kaydırma, yüksek kontrast + kontur ve katman JSON'u), çok-satırlı paragraf balon birleştirme (`_merge_bubble_lines`), tarayıcı/site filigran ve URL koruma filtresi (`is_watermark_or_url_text`), FastAPI iç sunucusu (`wbtoon_ai/server.py`: `GET /health`, `POST /v1/analyze`, `POST /v1/render`).
  - **Faz 2.2 (`src/backend/`):** `SafeLocalStorageProvider` (stream bazlı ve path traversal kilitli depolama), `PythonAiWorkerClient` (Python `@trace_step` telemetrilerini aynı `TraceId` altında `IDiagnosticTracer`'a aktaran istemci), `PipelineHub` (`/hubs/pipeline` SignalR grup yayını), `PageTranslationService` + `EfPageTranslationStore` (`SHA-256 ImageHashCache` + Analyze → `UnifiedLlmClient` → Render + Postgres kalıcılığı), `TranslateController` (`POST /api/v1/translate/pages`, `GET /chapters`, `GET /chapters/{id}`, `GET /storage/{*key}`) ve `JsonStringEnumConverter` (`Program.cs`).
  - **Faz 2.3 (`src/web-desktop/` — `Angular 22.3`, Port `4400`):** `@microsoft/signalr` entegreli `ApiClientService`, `SignalrService`, `SettingsService`, `DiagnosticLogService`; `TranslateStudioComponent` (sürükle-bırak yükleme + canlı SignalR ilerleme çubuğu), `WebtoonViewerComponent` (`0 px` kesintisiz dikey okuyucu + Türkçe/Orijinal/Yan Yana + etkileşimli balon katman denetleyicisi), `LibraryComponent`, `SettingsComponent` (6 aşamalı model + Antigravity proxy bağlantı testi), `DiagnosticsComponent` (`.NET` + `Python` birleşik trace & hata konsolu).
  - **Canlı Gerçek Sayfa E2E Doğrulaması (*The Return of the Crazy Demon - Chapter 222*):** `gemini-3.8-flash-tiered` üzerinden 3 konuşma balonu (`OLD MAN,` → `İHTİYAR,`, `IF YOU RETURN WITH, SAY, AN ARM CUT OFF,` → `MESELA BİR KOLUN KESİLMİŞ HÂLDE DÖNERSEN,`, `THETHIRD YOUNG MASTERWILL BEIN DANGER TOO.` → `ÜÇÜNCÜ GENÇ EFENDİ DE TEHLİKEYE GİRER.`) sol alt köşedeki `ASURASCANS.COM` filigranı bozulmadan Türkçeye render edildi ve PostgreSQL kütüphanesine kaydedildi.
- ✅ **Devir #002 (Faz 1):** `DiagnosticLogEngine` (`AppDbContext` + `LogDbContext` + JSONL deadletter), 6 aşamalı şifreli AI ayarları (`AiProviderSettingsService`), `UnifiedLlmClient`, Python `VramBudgetManager` + `SmartStitcher` + `TextDetector` + `OcrRouter` (`2844bfc`).
- ✅ **Devir #001 (Faz 0):** Çakışmasız Docker (`5435/6382/5675/9020`), `.\baslat.bat` / `.\durdur.bat`, `infra/scripts/verify-vision-models.py`, `infra/scripts/verify-llm-models.ps1`, `infra/scripts/quality-gate.ps1`, `.NET 10` çözümü (`fec3cd6`).

## 3. Bilinen Açık Sorunlar & İleriki Faz Notları
- `onnxruntime-gpu` Windows CUDA 12 wheel uyumu için `>=1.20.0,<1.25.0` (`1.24.4`) olarak sabitlenmiştir.
- Faz 4–5 (Mobil & Masaüstü) öncesinde `adb`, `Flutter 3.50` ve `Rust/Cargo` kurulacaktır.
- Hedef site bağlantıları Cloudflare WAF koruması arkasında olabildiğinden sunucu tarafı doğrudan HTTP çekimi yerine Faz 5'te planlanan gömülü WebView / ekran yakalama mimarisi kullanılacaktır.

## 4. Aktif Sistem Konfigürasyonu & Port Haritası
- Angular UI (`4400`), .NET 10 Backend API (`5301`), Python 3.12 AI Worker (`5305`), Postgres (`5435`), Redis (`6382`), RabbitMQ (`5675` / UI `15675`), MinIO (`9020` / UI `9021`), Antigravity Proxy (`8045`), Android USB (`adb reverse tcp:5301 tcp:5301`).
- Başlatma: `.\baslat.bat` | Güvenli durdurma: `.\durdur.bat` | Tüm test/kalite kapısı: `powershell -ExecutionPolicy Bypass -File infra\scripts\quality-gate.ps1`.

## 5. Sıradaki İlk İş
- **Faz 3 — Akıllı Seri Kelime Havuzu (`Glossary`), Birebir Yazı Stili/Font/Renk Klonlama, Toplu Kuyruk, Heartbeat ve 3-Yönlü Depolama:**
  1. **Faz 3.1:** `GlossaryRetrievalService` (`pgvector + pg_trgm` RRF hibrit arama), `DeterministicGlossaryGuard`, `GlossaryExtractConsumer` ve Angular Sözlük (`glossary`) ekranı.
  2. **Faz 3.2:** 3-Yönlü Stream Depolama (`GoogleDriveStorageProvider` + `MinioR2StorageProvider` tamamlama).
  3. **Faz 3.3:** `PipelineStateTracker` (15sn heartbeat + RabbitMQ zombi kurtarma) ve `BatchDownloadOrchestrator`.
  4. **Faz 3.4:** Birebir Tipografi, Renk (`fg_rgb`/degrade), Kontur (`stroke_rgb/width`), Kalınlık/İtalik/Açı Klonlama ve Baloncuksuz (`Free-Text` / `Sistem Penceresi` / `SFX`) Dizgi Motoru (`style_analyzer.py`, `font_matcher.py`, 8 Türkçe SIL OFL font arketipi, `test_style_cloning.py`).
