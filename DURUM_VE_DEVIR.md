# 📌 Wbtoon — Canlı Proje Durumu ve Bilgisayarlar Arası Yapay Zeka Devir Raporu (`DURUM_VE_DEVIR.md`)

> [!IMPORTANT]
> **YAPAY ZEKA AJANI İÇİN ZORUNLU BAŞLANGIÇ TALİMATI:**
> 1. Yeni sohbete/oturuma başlar başlamaz `git status -s` ve `git log -5 --oneline --date=iso` çalıştırıp reponun bu dokümanla birebir eşleştiğini doğrula.
> 2. Ana mimari anayasası olan `docs/DOK4_ADIM_ADIM_GELISTIRME_PLANI.md` kurallarına (parça parça kodlama, zorunlu unit test, DB log, subagent branch/model/merge disiplini) uy.
> 3. Hiçbir dosyada makineye özel mutlak yol (`D:\...`) kullanma; göreceli yol kullan.

## 1. Aktif Devir Kimliği
| Alan | Değer |
| :--- | :--- |
| **Devir Numarası** | **`#002`** (Faz 1 — Derin DB Log Motoru `DiagnosticLogEngine`, 6-Aşamalı Şifreli Model/Proxy Ayarları, `UnifiedLlmClient`, Python AI Vision Çekirdeği A) |
| **Son Güncelleme (ISO-8601)** | `2026-12-01T13:32:00+03:00` |
| **Ortam / Donanım** | `Windows`, `NVIDIA GeForce GTX 1650 (4096 MiB)`, `15.9 GB RAM`, `.NET 10.0.403`, `Python 3.12.16 (.venv)`, `ONNX Runtime 1.24.4 CUDA`, `Docker 29.8.1` |
| **Aktif Test / Kalite Kapısı** | `.NET UnitTests: 14/14 PASS` \| `.NET IntegrationTests (Postgres 5435): 3/3 PASS` \| `Python ruff: 0 Error` \| `Python pytest: 9/9 PASS` \| `CUDA ONNX: PASS (2481 MiB VRAM)` |
| **Aktif Branch / Uzak Repo** | `main` (`https://github.com/Muhammed-KRM/Wbtoon.git`) |

## 2. Tamamlanan İşler Geçmişi (`Devir #002 .. #001`)
- ✅ **Devir #002 (Faz 1):**
  - **Faz 1.1 (`DiagnosticLogEngine`):** `Wbtoon.Domain` iş & log entity'leri, `AppDbContext` + `LogDbContext` (`pgvector`, `pg_trgm`, `ValueGeneratedNever`), `InitialAppSchema` + `InitialLogSchema` PostgreSQL migration'ları (`5435`), `SecretMasker`, `BoundedDiagnosticTracer` + `BackgroundLogFlushService` (deadletter JSONL korumalı), `GlobalExceptionMiddleware`, `DiagnosticsController`.
  - **Faz 1.2 (6-Aşamalı Dinamik Ayar & LLM):** `ModelCatalogRegistry` (1 Aralık 2026 modelleri: `gemini-3.8-flash-tiered`, `gemini-3.5-flash-lite`, `claude-sonnet-5-5-medium`, `claude-opus-5-5-medium`, `gemini-4-*`, `translategemma` vb.), `AiProviderSettingsService` (`IDataProtectionProvider` şifreli saklama, maskeli DTO), `UnifiedLlmClient` (`IHttpClientFactory`, `<think>` temizliği, HTTP 400 parametre uyumu, `AllowFallbackToSecondaryProvider` kilidi, DB loglama), `SettingsController`, `AiProviderSettingsValidator`.
  - **Faz 1.3 (Python 3.12 AI Vision Çekirdeği A):** `wbtoon_ai/config.py` (`onnxruntime-gpu 1.24.4` CUDA 12 DLL hizalaması), `schemas.py`, `VramBudgetManager` (`LOW_VRAM_MODE` + `gpu_lock`), `@trace_step` (`tracer.py`), `SmartStitcher` (`stitch_and_split` + `slice_back_to_pages`), `TextDetector` (balon maskesi & düz-balon varyans analizi), `OcrRouter` (`ko/ja/en` + okuma sırası).
- ✅ **Devir #001 (Faz 0):** Çakışmasız Docker (`5435/6382/5675/9020`), `baslat.bat`/`durdur.bat`, `verify-vision-models.py`, `verify-llm-models.ps1`, `.NET 10` sln & yardımcı betikler (`fec3cd6`).

## 3. Bilinen Açık Sorunlar & İleriki Faz Notları
- `onnxruntime-gpu` sürümü Windows CUDA 12 wheel'leriyle uyumlu olması için `>=1.20.0,<1.25.0` (`1.24.4`) olarak sabitlendi ve `CUDAExecutionProvider` doğrulandı.
- Faz 4–5 (Mobil & Masaüstü) öncesinde `adb`, `Flutter 3.50` ve `Rust/Cargo` kurulacaktır.

## 4. Aktif Sistem Konfigürasyonu & Port Haritası
- Angular UI (`4400`), .NET 10 Backend API (`5301`), Python 3.12 AI Worker (`5305`), Postgres (`5435`), Redis (`6382`), RabbitMQ (`5675` / UI `15675`), MinIO (`9020` / UI `9021`), Antigravity Proxy (`8045`), Android USB (`adb reverse tcp:5301 tcp:5301`).

## 5. Sıradaki İlk İş
- **Faz 2 (Temel Uçtan Uca Çeviri MVP):** `HybridInpainter`, `TurkishTypesetter`, FastAPI `server.py` (`5305`), `SafeLocalStorageProvider`, `PythonAiWorkerClient`, `PipelineHub` (SignalR), `TranslateController`, canlı E2E test ve `Angular 22.3` Web Arayüzü (`4400`) ile "Sayfa Ver → Türkçe Çevrilmiş Gör".
