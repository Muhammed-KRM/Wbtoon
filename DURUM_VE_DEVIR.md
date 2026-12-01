# 📌 Wbtoon — Canlı Proje Durumu ve Bilgisayarlar Arası Yapay Zeka Devir Raporu (`DURUM_VE_DEVIR.md`)

> [!IMPORTANT]
> **YAPAY ZEKA AJANI İÇİN ZORUNLU BAŞLANGIÇ TALİMATI:**
> 1. Yeni sohbete/oturuma başlar başlamaz `git status -s` ve `git log -5 --oneline --date=iso` çalıştırıp reponun bu dokümanla birebir eşleştiğini doğrula.
> 2. Ana mimari anayasası olan `docs/DOK4_ADIM_ADIM_GELISTIRME_PLANI.md` kurallarına (parça parça kodlama, zorunlu unit test, DB log, subagent branch/model/merge disiplini) uy.
> 3. Hiçbir dosyada makineye özel mutlak yol (`D:\...`) kullanma; göreceli yol kullan.

## 1. Aktif Devir Kimliği
| Alan | Değer |
| :--- | :--- |
| **Devir Numarası** | **`#001`** (Faz 0 — Altyapı, Çakışmasız Portlar, Python 3.12 CUDA/ONNX + Proxy LLM Doğrulamaları & `.NET 10` Çözüm İskeleti) |
| **Son Güncelleme (ISO-8601)** | `2026-12-01T13:16:00+03:00` |
| **Ortam / Donanım** | `Windows`, `NVIDIA GeForce GTX 1650 (4096 MiB)`, `15.9 GB RAM`, `.NET 10.0.403`, `Python 3.12.16 (.venv)` + `uv`, `Docker 29.8.1` |
| **Aktif Test / Kalite Kapısı** | `.NET Build: 0 Warning / 0 Error` \| `xUnit: 2/2 PASS` \| `CUDA ONNX (GTX 1650): PASS (2380 MiB VRAM)` \| `Proxy LLM (3 model): PASS` |
| **Aktif Branch / Uzak Repo** | `main` (`https://github.com/Muhammed-KRM/Wbtoon.git`) |

## 2. Tamamlanan İşler Geçmişi (`Devir #001`)
- ✅ **Devir #001 (Faz 0):**
  - `docs/DOK4_ADIM_ADIM_GELISTIRME_PLANI.md` tek ana doküman olarak oluşturuldu ve 1 Aralık 2026 modellerine + çakışmasız portlara göre güncellendi.
  - Çakışmasız altyapı: `docker-compose.dev.yml` (`wbtoon-dev-postgres:5435`, `wbtoon-dev-redis:6382`, `wbtoon-dev-rabbitmq:5675/15675`, `wbtoon-dev-minio:9020/9021`), `.env.example`, `.gitignore`, `.editorconfig`, `README.md`, `baslat.bat`, `durdur.bat`.
  - Doğrulama & yardımcı betikler: `infra/scripts/verify-vision-models.py` (`ONNX Runtime 1.32.0 CUDAExecutionProvider = True`, `RapidOCR` OK, `2380 MiB VRAM`), `infra/scripts/verify-llm-models.ps1` (`gemini-3.8-flash-tiered`, `gemini-3.5-flash-lite`, `claude-sonnet-5-5-medium` canlı `ko/ja -> tr` JSON çeviri PASS), `quality-gate.ps1`, `dev-usb-android.ps1`, `sync-pc.ps1`.
  - `.NET 10` çözümü: `src/backend/Wbtoon.slnx` (`Wbtoon.Domain`, `Wbtoon.Application`, `Wbtoon.Infrastructure`, `Wbtoon.Api`, `Wbtoon.Worker`, `Wbtoon.UnitTests`, `Wbtoon.IntegrationTests`).

## 3. Bilinen Açık Sorunlar & İleriki Faz Notları
- Faz 4–5 (Mobil & Masaüstü) aşamalarına gelindiğinde `adb` (Android Platform Tools), `Flutter 3.50` ve `Rust/Cargo` kurulumları kullanıcı alanında doğrulanacaktır (şu an backend & AI fazları için engel değildir).
- Proxy'de `gemini-3.8-flash-low/medium` (`400`), `gemini-3.8-flash-high` (`403`) ve `gemini-4-argon-low/medium` (zaman aşımı) döndüğü için varsayılan canlı model `gemini-3.8-flash-tiered` olarak ayarlandı.

## 4. Aktif Sistem Konfigürasyonu & Port Haritası
- Angular UI (`4400`), .NET 10 Backend API (`5301`), Python 3.12 AI Worker (`5305`), Postgres (`5435`), Redis (`6382`), RabbitMQ (`5675` / UI `15675`), MinIO (`9020` / UI `9021`), Antigravity Proxy (`8045`), Android USB (`adb reverse tcp:5301 tcp:5301`).

## 5. Sıradaki İlk İş
- **Faz 1.1:** Veritabanı şeması (`AppDbContext` + `LogDbContext` + `pgvector`) ve çok gelişmiş veritabanı log/izleme sistemi (`DiagnosticLogEngine` + `BoundedDiagnosticTracer` + `BackgroundLogFlushService` + `GlobalExceptionMiddleware` + `DiagnosticsController`) + birim/entegrasyon testleri.
