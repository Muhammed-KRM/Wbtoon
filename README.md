# Wbtoon — Çok Kullanıcılı Evrensel Webtoon Makine Çeviri Platformu

Korece (`ko`), Japonca (`ja`) ve İngilizce (`en`) webtoon/manhwa/manga içeriklerini Türkçe (`tr`) ve seçilebilir diğer hedef dillere çeviren modüler platform.

## Ana Dokümantasyon
- Tek yetkili mimari ve faz planı: [`docs/DOK4_ADIM_ADIM_GELISTIRME_PLANI.md`](docs/DOK4_ADIM_ADIM_GELISTIRME_PLANI.md)
- Canlı durum ve bilgisayarlar arası devir raporu: [`DURUM_VE_DEVIR.md`](DURUM_VE_DEVIR.md)

## Çakışmasız Port Haritası (OtoEdit / VideoOzet / SesliKitap ile Birlikte Çalışır)
- **Angular UI:** `4400` (`http://localhost:4400`)
- **.NET 10 API & Swagger & SignalR:** `5301` (`http://localhost:5301/swagger`)
- **Python 3.12 AI GPU Worker:** `5305` (`http://127.0.0.1:5305/health`)
- **PostgreSQL 16 (`pgvector`):** `127.0.0.1:5435`
- **Redis 7:** `127.0.0.1:6382`
- **RabbitMQ 3 (AMQP / Yönetim):** `127.0.0.1:5675` / `http://localhost:15675`
- **MinIO (S3 / Konsol):** `127.0.0.1:9020` / `http://localhost:9021`

## Hızlı Başlatma ve Güvenli Durdurma
- Başlat: `.\baslat.bat` (veya duraklamasız `.\baslat.bat --no-pause`)
- Durdur: `.\durdur.bat` (yalnızca `Wbtoon` servislerini durdurur; diğer projelerin süreçlerine dokunmaz)
- Kalite Kapısı: `.\infra\scripts\quality-gate.ps1`
- USB Android (`adb reverse`): `.\infra\scripts\dev-usb-android.ps1`
