# Wbtoon AI Studio — Kurulum ve Kullanım Rehberi (`BENI_OKU.md`)

**Wbtoon AI Studio**, Webtoon / Manhwa / Manga bölümlerini yerel GPU/ONNX görme boru hattı (`Python 3.12`) ve `.NET 10` API üzerinden yüksek hızda Türkçeye çeviren, **4 farklı platformda** çalışan çoklu-platform çizgi roman çeviri ve okuma stüdyosudur:

1. **Web Sürümü** (`Angular 22.3` — `http://127.0.0.1:4400`)
2. **Masaüstü Uygulaması** (`Tauri 2` + `Native WebView2` — gömülü tarayıcı destekli)
3. **Chrome / Edge Tarayıcı Eklentisi** (`Manifest V3` — açık sekmede **Oto-Hızlı Tüm Sayfa**, **Anlık Ekran `Alt+T`** ve **Stüdyo Kalitesi + Kütüphane**)
4. **Telefon Uygulaması** (`Flutter` — Android & iOS, Direct Mode & Server Mode)

---

## 0. Ön Koşullar (Hangi Araçlar Kurulu Olmalı?)

| Araç | Gerekli Sürüm | Hangi Platform İçin? |
|---|---|---|
| **.NET SDK** | `.NET 10.0+` | Web, Masaüstü, Chrome Eklentisi (Backend API `5301`) |
| **Python** | `3.11` veya `3.12` | Web, Masaüstü, Chrome Eklentisi (AI Worker `5305`, CUDA/ONNX) |
| **Node.js & npm** | `Node 20+` | Web, Masaüstü, Chrome Eklentisi |
| **Rust (Cargo)** *(opsiyonel)* | `1.80+` | Sadece Masaüstü uygulamasını (`wbtoon_desktop.exe`) sıfırdan derlemek için |
| **Flutter SDK** *(opsiyonel)* | `3.24+` (Dart `3.14+`) | Sadece Telefon (Android / iOS) uygulamasını çalıştırmak/derlemek için |
| **NVIDIA GPU (CUDA 12)** *(önerilen)* | 4 GB+ VRAM | AI Worker'ın yüksek hızda çalışması için (CPU fallback mevcuttur) |

---

## 1. Hızlı İlk Kurulum (Windows — Tek Tık `.bat`)

Repoyu klonladıktan sonra proje ana klasöründeki **`wbtoon-kurulum.bat`** dosyasına çift tıklayın (veya terminalden `.\wbtoon-kurulum.bat` çalıştırın).

Bu betik otomatik olarak şunları yapar:
1. `dotnet`, `python`, `node`, `npm` kurulu mu kontrol eder.
2. `src\ai-worker\.venv` sanal ortamını oluşturup tüm Python GPU/ONNX paketlerini kurar.
3. `src\backend\Wbtoon.Api` `.NET 10` projesini indirip derler.
4. `src\packages\universal-capture` ve `src\browser-extension` paketlerini kurup Chrome/Edge eklentisini `src\browser-extension\dist` klasörüne derler.
5. `src\web-desktop` Angular bağımlılıklarını yükler.

### İlk Çalıştırmada LLM / Çeviri API Ayarı
Uygulama ilk kez açıldığında (`http://127.0.0.1:4400/settings` veya sağ üstteki **Ayarlar** menüsü):
- **LLM Sağlayıcı / Base URL**, **Model Adı** ve **API Anahtarı** alanlarını kaydedin (Gemini / OpenAI uyumlu herhangi bir endpoint veya yerel proxy kullanılabilir).
- Ayarlar yerel veritabanında şifreli olarak saklanır, bir kez girmeniz yeterlidir.

---

## 2. Web Sürümü (Tarayıcıda Wbtoon Studio)

### A) Tek Tıkla Başlatma (Önerilen)
Proje kök dizinindeki **`wbtoon-baslat-web.bat`** dosyasına çift tıklayın.
- **Pencere 1:** Python AI Worker (`http://127.0.0.1:5305` — `WBTOON_LOW_VRAM_MODE=false` ile sıcak VRAM modunda)
- **Pencere 2:** `.NET 10` API (`http://127.0.0.1:5301`)
- **Pencere 3:** Angular Web Studio (`http://127.0.0.1:4400`)
- 5 saniye sonra tarayıcınızda otomatik olarak `http://127.0.0.1:4400` açılır.

### B) Manuel Terminal Komutları (PowerShell — 3 Ayrı Sekme)
1. **Sekme 1 — Python AI Worker (`5305`):**
   ```powershell
   cd src\ai-worker
   $env:WBTOON_LOW_VRAM_MODE="false"
   .\.venv\Scripts\python.exe -m uvicorn wbtoon_ai.server:app --host 127.0.0.1 --port 5305
   ```
2. **Sekme 2 — `.NET 10` Backend API (`5301`):**
   ```powershell
   cd src\backend
   dotnet run --project Wbtoon.Api\Wbtoon.Api.csproj --no-launch-profile --urls http://127.0.0.1:5301
   ```
3. **Sekme 3 — Angular Web Arayüzü (`4400`):**
   ```powershell
   cd src\web-desktop
   npx ng serve --host 127.0.0.1 --port 4400
   ```
4. Tarayıcıda **`http://127.0.0.1:4400`** adresini açın.

---

## 3. Masaüstü Uygulaması (Tauri 2 + Native WebView2)

Masaüstü uygulaması, Web Studio'yu **yerel Windows penceresi** ve **gömülü WebView2 tarayıcı** ile çalıştırır.

### A) Tek Tıkla Başlatma (Derlenmiş `.exe` Varsa)
Proje kök dizinindeki **`wbtoon-baslat-masaustu.bat`** dosyasına çift tıklayın.
- Arka planda AI Worker (`5305`), `.NET API` (`5301`) ve Angular (`4400`) servislerini başlatır.
- Ardından `wbtoon_desktop.exe` (önce `release`, yoksa `debug`) masaüstü penceresini açar.
- *(Servisler zaten açıksa sadece masaüstü penceresini açmak için `start-desktop-webview2.bat` dosyasını da kullanabilirsiniz.)*

### B) Masaüstü Uygulamasını İlk Kez Derleme (Rust Gerekir)
Eğer `wbtoon_desktop.exe` henüz bilgisayarınızda derlenmemişse, `src\web-desktop` klasöründe şu komutlardan birini çalıştırın:

- **Geliştirme modunda hemen açmak için:**
  ```powershell
  cd src\web-desktop
  npx tauri dev
  ```
- **Kalıcı `.exe` (Release) üretmek için:**
  ```powershell
  cd src\web-desktop
  npx tauri build
  ```
  Derleme tamamlandığında çalıştırılabilir dosya `src\web-desktop\src-tauri\target\release\wbtoon_desktop.exe` konumunda oluşur.

---

## 4. Chrome / Edge Tarayıcı Eklentisi (Manifest V3)

Herhangi bir webtoon / manga sitesini kendi normal Chrome veya Edge tarayıcınızda açıp **sayfadan ayrılmadan** anında Türkçeleştirmenizi sağlar.

### A) Eklentiyi Derleme
Proje kök dizinindeki **`wbtoon-eklenti-derle.bat`** dosyasına çift tıklayın (veya manuel olarak `cd src\browser-extension` içinde `npm install` ve `npm run build` çalıştırın).
Betik derleme bitince `src\browser-extension\dist` klasörünü otomatik olarak Dosya Gezgini'nde açar.

### B) Chrome veya Edge'e Yükleme
1. Tarayıcınızın adres çubuğuna **`chrome://extensions`** (Edge için **`edge://extensions`**) yazıp Enter'a basın.
2. Sağ üstten **Geliştirici modu (Developer mode)** anahtarını açın.
3. Sol üstten **Paketlenmemiş öğe yükle (Load unpacked)** butonuna tıklayın.
4. `src\browser-extension\dist` klasörünü seçin.
5. Tarayıcı araç çubuğundaki yapboz (Eklentiler) simgesinden **Wbtoon AI Studio** eklentisini sabitleyin.

### C) Eklentiyi Kullanma (3 Çeviri Modu)
> **Önemli:** Eklenti yerel API ile konuşur. Kullanmadan önce `wbtoon-baslat-web.bat` (veya en azından AI Worker `5305` + `.NET API` `5301`) açık olmalıdır.

Herhangi bir çizgi roman bölümünü açtığınızda sağ alttaki **Wbtoon Dock**'tan veya eklenti popup'ından 3 moddan birini seçebilirsiniz:
1. **`⚡ OTO-HIZLI TÜM SAYFA` (Önerilen — En Hızlı):** Siz daha aşağı inmeden sayfadaki tüm şeritleri yukarıdan aşağı mikro paketler halinde (`2 + 3 + 3...`) tarar, görseli yeniden render etmeden balonların üstüne doğrudan Türkçe CSS katmanı yerleştirir.
2. **`⚡ SADECE EKRAN (Alt+T)`:** Sadece o an ekranda gördüğünüz alanı yakalayıp anında üstüne Türkçe balon bindirir (klavye kısayolu: **`Alt + T`**).
3. **`📖 STÜDYO + KÜTÜPHANEYE KAYDET`:** Görselleri yüksek kalitede (`LaMa` inpaint + çizgi roman fontu) yeniden işler, sayfadaki resimlerin yerine koyar ve bölümü kalıcı olarak **Kütüphane (`http://127.0.0.1:4400/library`)** sayfasına kaydeder.

---

## 5. Telefon Uygulaması (Flutter — Android & iOS)

Mobil uygulama (`src\mobile`) iki modda çalışabilir:
- **Direct Mode (Bağımsız):** Telefonun kendi ML Kit OCR'ı + doğrudan LLM API anahtarınızla bilgisayar açık olmadan çeviri yapar.
- **Server Mode (Bilgisayara Bağlı):** Bilgisayarınızdaki `.NET API (5301)` + GPU AI Worker'a aynı Wi-Fi (LAN) üzerinden bağlanarak yüksek kalite çeviri alır.

### A) Bağımlılıkları Yükleme ve Çalıştırma
1. Bilgisayarda [Flutter SDK](https://docs.flutter.dev/get-started/install) kurulu olduğundan emin olun (`flutter doctor`).
2. Android telefonunuzu USB ile bağlayın (Geliştirici Seçenekleri -> USB Hata Ayıklama açık) veya Android Emülatör başlatın.
3. Terminalde şu komutları çalıştırın:
   ```powershell
   cd src\mobile
   flutter pub get
   flutter run
   ```

### B) Telefona Kurulabilir APK Üretme (Android)
```powershell
cd src\mobile
flutter build apk --release
```
Üretilen APK dosyası `src\mobile\build\app\outputs\flutter-apk\app-release.apk` yolunda oluşur; telefonunuza atıp doğrudan kurabilirsiniz.

### C) Server Mode İçin Bilgisayar IP Adresi
Telefondan bilgisayarınızdaki backend'e bağlanmak için:
- Bilgisayarınızda backend'i tüm ağ arayüzlerinden dinleyecek şekilde başlatın:
  ```powershell
  cd src\backend
  dotnet run --project Wbtoon.Api\Wbtoon.Api.csproj --no-launch-profile --urls http://0.0.0.0:5301
  ```
- Telefon uygulamasının **Ayarlar** ekranında sunucu adresini `http://<BILGISAYAR_YEREL_IP>:5301` (örneğin `http://192.168.1.35:5301`) olarak girin.

---

## 6. Sık Karşılaşılan Sorunlar ve Hızlı Çözümler

| Sorun | Çözüm |
|---|---|
| Eklentide **"API Çevrimdışı"** veya bağlantı hatası görünüyor | `wbtoon-baslat-web.bat` ile `5305` ve `5301` servislerinin açık olduğunu doğrulayın. Kontrol: `http://127.0.0.1:5301/health` ve `http://127.0.0.1:5305/health`. |
| Çeviri yavaşlıyor / her karede model yeniden yükleniyor | Python AI Worker'ı `$env:WBTOON_LOW_VRAM_MODE="false"` ortam değişkeniyle başlatın (`.bat` dosyaları bunu otomatik yapar). |
| Eklenti kodunu güncelledim ama Chrome'da değişiklik görünmüyor | `wbtoon-eklenti-derle.bat` çalıştırın, ardından `chrome://extensions` sayfasında Wbtoon eklentisinin **Yenile (↻)** butonuna basın ve açık manga sekmesini `F5` ile yenileyin. |
| Çevrilen bölümler nereye kaydediliyor? | **Stüdyo + Kütüphaneye Kaydet** moduyla çevrilen bölümler `http://127.0.0.1:4400/library` (Kütüphane) sayfasında ve diskte `src/backend/Wbtoon.Api/App_Data/storage` altında saklanır. |
| Cloudflare / CAPTCHA ekranı çıkıyor | Güvenlik doğrulamasını tarayıcınızda manuel olarak geçin; sayfa açıldıktan sonra Wbtoon eklentisi çeviriye devam eder. |

---

## 7. Proje Kökündeki `.bat` Betikleri Özeti

- **`wbtoon-kurulum.bat`** — İlk kurulum (Python `.venv`, `.NET`, `npm`, Chrome eklentisi derleme).
- **`wbtoon-baslat-web.bat`** — AI Worker (`5305`) + `.NET API` (`5301`) + Web Studio (`4400`) başlatır ve tarayıcıyı açar.
- **`wbtoon-baslat-masaustu.bat`** — Tüm servisleri + Tauri Masaüstü uygulamasını (`wbtoon_desktop.exe`) başlatır.
- **`wbtoon-eklenti-derle.bat`** — Chrome/Edge eklentisini derler ve `dist` klasörünü açar.
- **`start-desktop-webview2.bat`** — Servisler zaten çalışırken yalnızca masaüstü WebView2 penceresini hızlıca açar.
