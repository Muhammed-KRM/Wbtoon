# DOK4 — Adım Adım Geliştirme Planı ve Ana Mimari Anayasası (`wbtoon`)

> **Belge Türü:** Tek Yetkili Ana Tasarım, Mimari ve Adım Adım Uygulama Planı  
> **Tarih:** 2026-12-01  
> **Durum:** Kodlama Öncesi Nihai Şartname (Onay Sonrası Faz 0 Başlatılacaktır)  
> **Taşınabilirlik Kuralı:** Bu belgedeki tüm proje içi dosya referansları repo köküne göre göreceli (`src/...`, `infra/...`, `DURUM_VE_DEVIR.md`) yazılmıştır; hiçbir dosyada makineye özel mutlak yol kullanılmaz.

---

## İçindekiler

- [Bölüm 1 — Projenin Amacı, Özellik Kapsamı ve Kesin Yasaklar](#bölüm-1--projenin-amacı-özellik-kapsamı-ve-kesin-yasaklar)
  - [1.1 Projenin Amacı ve Vizyonu](#11-projenin-amacı-ve-vizyonu)
  - [1.2 Kesin Yapılacak Çekirdek Özellikler (MUST-HAVE)](#12-kesin-yapılacak-çekirdek-özellikler-must-have)
  - [1.3 Opsiyonel / Olması Güzel Yan Özellikler (NICE-TO-HAVE)](#13-opsiyonel--olması-güzel-yan-özellikler-nice-to-have)
  - [1.4 Kesinlikle Yapılmaması Gerekenler (STRICTLY FORBIDDEN)](#14-kesinlikle-yapılmaması-gerekenler-strictly-forbidden)
- [Bölüm 2 — Kullanılacak Teknolojiler, Kütüphaneler, AI Modelleri ve Açık Kaynak Referanslar](#bölüm-2--kullanılacak-teknolojiler-kütüphaneler-ai-modelleri-ve-açık-kaynak-referanslar)
  - [2.1 Çok-Dilli (Polyglot) Teknoloji Yığını (1 Aralık 2026 Güncel)](#21-çok-dilli-polyglot-teknoloji-yığını-1-aralık-2026-güncel)
  - [2.2 Güncel AI Modelleri Kataloğu ve Fiyat/Performans Tablosu](#22-güncel-ai-modelleri-kataloğu-ve-fiyatperformans-tablosu)
  - [2.3 Açık Kaynak Projeler ve Önceki Projelerimizden Alınan Mimariler](#23-açık-kaynak-projeler-ve-önceki-projelerimizden-alınan-mimariler)
- [Bölüm 3 — Proje Mimarisi, Eksiksiz Dosya Yapısı, Haberleşme, Log ve Güvenlik](#bölüm-3--proje-mimarisi-eksiksiz-dosya-yapısı-haberleşme-log-ve-güvenlik)
  - [3.1 Genel Mimari Desenler ve İsimlendirme Standartları](#31-genel-mimari-desenler-ve-isimlendirme-standartları)
  - [3.2 Eksiksiz Monorepo Klasör ve Dosya Yapısı (Tek Tek Açıklamalı)](#32-eksiksiz-monorepo-klasör-ve-dosya-yapısı-tek-tek-açıklamalı)
  - [3.3 Teknoloji Ağacı ↔ Dosya Eşleştirme Matrisi](#33-teknoloji-ağacı--dosya-eşleştirme-matrisi)
  - [3.4 Servisler Arası Haberleşme, Ofis Geliştirme Akışı ve Direct/Server Modları](#34-servisler-arası-haberleşme-ofis-geliştirme-akışı-ve-directserver-modları)
  - [3.5 Veritabanı Şeması ve Çok Gelişmiş Veritabanı Log/İzleme Sistemi](#35-veritabanı-şeması-ve-çok-gelişmiş-veritabanı-logizleme-sistemi)
  - [3.6 Güvenlik Önlemleri ve Çökme Önleme (Crash-Proofing) Stratejileri](#36-güvenlik-önlemleri-ve-çökme-önleme-crash-proofing-stratejileri)
- [Bölüm 4 — Uyulması Gereken Kurallar, SOLID, Güvenli Kod ve AI Çalışma Disiplini](#bölüm-4--uyulması-gereken-kurallar-solid-güvenli-kod-ve-ai-çalışma-disiplini)
  - [4.1 SOLID, Temiz Kod ve Mimari Sınır Kuralları](#41-solid-temiz-kod-ve-mimari-sınır-kuralları)
  - [4.2 Güvenli Kod Yazma Kuralları](#42-güvenli-kod-yazma-kuralları)
  - [4.3 Yapay Zeka Geliştirme, Test, Alt Ajan ve Devir Teslim Disiplini](#43-yapay-zeka-geliştirme-test-alt-ajan-ve-devir-teslim-disiplini)
- [Bölüm 5 — Fazlara Ayrılmış Adım Adım Geliştirme ve Doğrulama Planı](#bölüm-5--fazlara-ayrılmış-adım-adım-geliştirme-ve-doğrulama-planı)
  - [5.1 Faz Bağımlılık Haritası (Faz 0 – Faz 8)](#51-faz-bağımlılık-haritası-faz-0--faz-8)
  - [5.2 Detaylı Faz ve Alt-Faz Planları](#52-detaylı-faz-ve-alt-faz-planları)
  - [5.3 Ek: Projemizin Resmi `DURUM_VE_DEVIR.md` Başlangıç Şablonu](#53-ek-projemizin-resmi-durum_ve_devirmd-başlangıç-şablonu)

---

## Bölüm 1 — Projenin Amacı, Özellik Kapsamı ve Kesin Yasaklar

### 1.1 Projenin Amacı ve Vizyonu

Bu projenin amacı; **Korece (`ko`), Japonca (`ja`) ve İngilizce (`en`)** başta olmak üzere yabancı dillerdeki webtoon, manhwa, manga ve dikey şerit çizgi romanları **Türkçe (`tr`)** (ve kullanıcının seçebildiği diğer hedef dillere) yüksek görsel temizlik ve seri içi tutarlı bağlam kalitesiyle çeviren; **hem tek başına mobil cihazda, hem geliştirici bilgisayarında (ofis/ev — modemsiz), hem ucuz kişisel sunucuda, hem de App Store & Google Play'de çok kullanıcılı SaaS olarak** çalışabilen evrensel bir makine çeviri ve okuma platformu üretmektir.

Platform tek bir çalışma şekline hapsedilmez; aşağıdaki **4 esnek çalışma modunun tamamını** aynı çekirdek mimari üzerinde destekler:

| Çalışma Modu | Kim, Nerede Kullanır? | Sunucu / Altyapı İhtiyacı | Temel Amaç |
| :--- | :--- | :--- | :--- |
| **1. Bağımsız Telefon Modu (`Direct Mode`)** | Geliştirici veya bireysel kullanıcı (Play Store öncesi APK / TestFlight) | **`\$0/ay` sunucusuz** (sadece dış LLM API) | Telefonun kendi başına ML Kit v2 OCR + ONNX Mobile LaMa + SQLite sözlük + doğrudan LLM API ile okuma, tarayıcıdan yakalama, indirme ve çevirme yapabilmesi. |
| **2. Yerel PC / Ofis Modu (`Docker + USB`)** | Şirket veya ev bilgisayarında geliştirme/test | Yerel `Docker Compose` + USB `adb reverse` (modeme dokunmadan) | Tüm AI GPU/ONNX motorunu (`GTX 1650` dahil), `.NET 10` backend'i, `PostgreSQL/pgvector`, `Redis`, `RabbitMQ` ve `MinIO`'yu kurumsal ağa port açmadan test etmek. |
| **3. Ucuz Kişisel Sunucu / Beta Modu** | Kendi uzak sunucun + arkadaş/beta grubu | `Hetzner VPS (~€4/ay)` + `Cloudflare R2` + `Modal Serverless GPU` (`\$30/ay` ücretsiz kredi) | Telefon/Web/Masaüstü arasında senkronizasyon ve ağır sunucu GPU modellerini (`YOLO26`, `PaddleOCR-VL`, `LaMa`) çok düşük maliyetle kullanmak. |
| **4. Çok Kullanıcılı SaaS & Mağaza Modu** | App Store & Google Play kullanıcıları | Ölçeklenen Bulut Kubernetes / Serverless GPU + CDN | Abonelik/kredi sistemi, paylaşılan SHA-256 görsel önbelleği ve binlerce eşzamanlı kullanıcı desteği. |

---

### 1.2 Kesin Yapılacak Çekirdek Özellikler (MUST-HAVE)

1. **Eklentisiz Uygulama İçi Tarayıcı (Masaüstü & Mobil):**
   - Kullanıcı uygulamayı tıpkı standart bir tarayıcı gibi açar (varsayılan başlangıç Google veya kullanıcının yer imleri), istediği webtoon sitesine gider.
   - **Tarayıcı eklentisi gerektirmez:** Masaüstünde `Tauri WebView2`, mobilde `Android WebView` / `iOS WKWebView` içine evrensel yakalama script'i doğrudan enjekte edilir.
2. **Bağımsız Ekran Üstü / Yüzen Balon Çevirici (`Bubble Translate`):**
   - Kullanıcı başka bir tarayıcıda veya uygulamada gezerken yan tarafta duran bağımsız kontrol butonu veya otomatik kaydırma-durma tetiği ile anlık ekran çevirisi alabilir.
   - **Android:** `SYSTEM_ALERT_WINDOW` + `MediaProjection` Foreground Service ile gerçek sistem geneli yüzen balon ve şeffaf metin katmanı.
   - **Windows Masaüstü:** Rust `Windows Graphics Capture (WGC)` + `WS_EX_LAYERED | WS_EX_TRANSPARENT` tıklamayı alttaki pencereye geçiren şeffaf katman.
   - **iOS:** Apple sandbox sınırları nedeniyle Uygulama İçi `WKWebView` + `Safari Web Extension` + `iOS Share Extension` üçlüsüyle eksiksiz karşılık.
3. **3 Katmanlı Evrensel İndirici ve Çoklu Seri/Bölüm Kuyruğu:**
   - **Tek Bölüm**, **Seçili Bölümler / Tüm Seri** ve **Çoklu Seri Toplu İndirme** kuyruğu (duraklat, devam et, hatalıyı yeniden dene, hız sınırlama).
   - **%100 Doğru Sıra Garantisi:** Asenkron ağ yanıtları karışık gelse bile görseller DOM mutlak dikey koordinatına (`rect.top + window.scrollY`) göre sıralanır; reklam/ikon/avatarlar elenir.
   - **3 Yakalama Katmanı:** (1) DOM + Ağ/Resource önbelleği yakalama (`WebResourceResponseReceived` / `shouldInterceptRequest`), (2) Dinamik `<canvas>` siteler için kontrollü otomatik kaydırma + piksel örtüşmeli birleştirme, (3) Sezgisel bölüm linki keşfi + görsel "Element Picker" (kullanıcı 1–2 bölüme dokunur, sistem deseni geneller).
4. **Uçtan Uca Webtoon AI İşleme Hattı:**
   - `SmartStitch` (parçaları birleştirme) → `SmartSplit` (yatay satır varyansına göre **metinsiz oluklardan** bölme — kesim çizgisindeki balonların ikiye bölünmesini önler) → Balon/Metin Tespiti → Çok Dilli OCR (`ko`, `ja`, `en`) → Hibrit Temizleme (Düz-Balon Hızlı Dolgu + `LaMa` Inpainting) → Bağlamlı Çeviri → Türkçe Tipografi (`ğ, ü, ş, ı, İ, ö, ç` destekli font, balon poligonu içi ikili arama punto boyutlandırma, otomatik kontur).
5. **İki Kademeli Çeviri Profili + 6 Aşamalı Tam Kullanıcı Kontrollü Model Ayarı:**
   - **Canlı Ekran Profili (Hız Öncelikli — hedef `< 1.5–2.5 sn`):** Hafif OCR + Düz-Balon Dolgu + hızlı/ekonomik LLM (`Gemini 3.8 Flash`, `Gemini 3.5 Flash-Lite`, `Qwen3.8-Flash` vb.).
   - **İndirilen Bölüm Profili (Kalite Öncelikli):** Tam `SmartStitch` + `YOLO26/CTD` + `PaddleOCR-VL` + `LaMa` (veya opsiyonel `FLUX.1-Fill`) + Sözlüklü yüksek muhakeme LLM (`Gemini 3.8 Flash`, `Gemini 4 Hydrogen/Neon/Argon/Carbon`, `DeepSeek V4 Pro`, `GPT-6.2 Sol` veya yerel `TranslateGemma`).
   - **Kullanıcı Seçim Özgürlüğü:** Her 6 aşamada (Tespit, OCR, Inpainting, Canlı LLM, Stüdyo LLM, Sözlük/QC LLM) model, sağlayıcı, özel `BaseUrl` (ör. kendi Antigravity/OpenAI-uyumlu proxy'n), `ApiKey` ve `AllowFallbackToSecondaryProvider` (Kesin Sağlayıcı Kilidi) ayarlardan değiştirilebilir.
6. **Seriye Özel Akıllı Kelime Havuzu (`Auto-Learning Series Glossary`):**
   - Karakter adları, özel yetenekler, mekan adları ve hitap/ton kuralları seriye bağlı tutulur.
   - Bölüm çevrilirken LLM'in çıkardığı yeni özel isimler sözlük adayı olarak kaydedilir, sonraki bölümlere **Prompt Cache** ile enjekte edilir ve **`DeterministicGlossaryGuard`** çeviri çıktısında kilitli terimlerin tutarlılığını doğrular.
7. **3-Yönlü Esnek Depolama:**
   - Kullanıcı her seri veya indirme için hedefi seçebilir: (1) **Cihazda Seçilen Tam Klasör** (PC klasör seçici / Android SAF), (2) **Kullanıcının Google Drive'ında Seçtiği Klasör** (OAuth2), (3) **Platform Bulutu** (`MinIO` / `Cloudflare R2`).
8. **Çok Gelişmiş Veritabanı Log, Fonksiyon/Değişken İzleme ve Hata Kayıt Sistemi (`DiagnosticLogEngine`):**
   - Her fonksiyon çağrısını, kritik giriş/yerel/çıkış değişken özetlerini (hassas veriler maskeli), süre/bellek/VRAM metriklerini, dış LLM API istek/yanıtlarını ve oluşan istisnaları **yapısal olarak veritabanına** kaydeder (bkz. Bölüm 3.5).
9. **Birebir Görsel Tipografi, Renk, Kontur ve Baloncuksuz Stil Klonlama (`Style & Font Cloning`):**
   - Sistem hiçbir sahneye tek tip düz siyah/beyaz yazı dayatmaz; orijinal eserin görsel ruhunu otomatik analiz ederek Türkçeye taşır:
   - **Renk & Efekt Klonlama:** Harf çekirdeği maskesinden gerçek yazı rengi (`fg_rgb` — kırmızıysa kırmızı, altın sarısıysa sarı, siyahsa siyah), dikey renk geçişi (`linear_gradient`), dış kontur rengi ve piksel kalınlığı (`stroke_rgb`, `stroke_width`), gölge (`drop_shadow`) ve sistem pencereleri için dış ışıma (`outer_glow`) çıkarılır.
   - **Kalınlık, İtalik & Açı Klonlama:** Mesafe dönüşümü (`Stroke Width / Cap Height` oranı) ile kalınlık (`Light`, `Regular`, `Bold`, `Black`), Sobel dikey eğim histogramı ile italiklik (`is_italic`) ve `minAreaRect` poligon açısı ile döndürme açısı (`rotation_deg`) birebir korunur.
   - **6 Konteyner & Baloncuksuz Serbest Metin Desteği:** `speech_bubble` (standart konuşma), `scream_jagged` (dikenli bağırma balonu), `thought_whisper` (bulut/kesikli iç ses), `narration_box` (köşeli anlatıcı/Murim kutusu), `system_window` (Manhwa RPG/Statü penceresi) ve **`free_text_or_sfx` (baloncuksuz doğrudan çizim üstü yazı / ses efekti — dikdörtgen boyamadan sadece harf iskelet maskesini `LaMa` ile silip orijinal renk/kontur/açıyla geri basma)**.
   - **Çoklu Font Ailesi Eşleştirme:** 8 çizgi roman tipografi arketipi + `%100` Türkçe glif (`ğĞüÜşŞıİöÖçÇÂâ`) doğrulamalı açık lisanslı (SIL OFL) yerleşik font paketi ve kullanıcı özel `.ttf/.otf` yükleme desteği.

---

### 1.3 Opsiyonel / Olması Güzel Yan Özellikler (NICE-TO-HAVE)

- **Tahribatsız Katmanlı Balon & Maske Editörü:** `Koharu` / `BallonsTranslator` mantığıyla her sayfanın balon koordinatlarını ve metin katmanını JSON olarak saklayıp kullanıcının sonradan metni, fontu veya boyutu elle düzeltebilmesi.
- **Çoklu Format Dışa Aktarma:** Çevrilmiş bölümleri `CBZ`, `ZIP`, `PDF` veya katmanlı `PSD` olarak dışa aktarma.
- **Web Tarayıcı Tabanlı Canlı Sekme Paylaşımı (`getDisplayMedia` + Document PiP):** Kurulumsuz web sürümünde kullanıcı sekme izni verirse yan PiP penceresinde canlı çeviri.
- **Yeni Bölüm Takibi ve Bildirim:** Kullanıcının yer imine eklediği seri URL'lerinde yeni bölüm çıktığında arka plan kontrolüyle bildirim (kullanıcı tanımlı kuralla).
- **Sözlük & Yakalama Şablonu Paylaşımı:** JSON formatında seri sözlüğü ve özel site CSS seçici şablonu içe/dışa aktarma.
- **Abonelik / Kredi Ödeme Katmanı:** Faz 8'de SaaS yayınına geçerken Stripe / RevenueCat (Google Play Billing & Apple IAP) entegrasyonu.

---

### 1.4 Kesinlikle Yapılmaması Gerekenler (STRICTLY FORBIDDEN)

| Yasaklanan Yaklaşım | Teknik / Hukuki / Mimari Kök Nedeni |
| :--- | :--- |
| **1. Uygulama içine gömülü korsan katalog veya scraper deposu koymak** | Google Play ve Apple App Store tarafından kesin **telif reddi / hesap kapatma** sebebidir. Uygulama genel amaçlı tarayıcı + kişisel çeviri/arşiv aracı olarak kalmalıdır. |
| **2. CAPTCHA, anti-bot, DRM veya ödeme duvarı (paywall) atlatmaya çalışmak** | Güvenlik ve mağaza politikası ihlalidir. Otomasyon CAPTCHA/paywall gördüğü anda durur ve kontrolü kullanıcıya bırakır. |
| **3. Backend'de `if (StandaloneMode) SQLite else PostgreSQL` ikili veritabanı yolu yazmak** | `VideoOzet` projesinde görüldüğü üzere EF Core sağlayıcı farkları (`ILike`, `pgvector`, `SQLITE_BUSY`) ve `PRAGMA` yamaları başka bilgisayarlarda garip hatalara yol açar. Backend tek sunucu mimarisiyle (`PostgreSQL`) kalır; sunucusuz mod saf istemci (`Direct Mode` + yerel `SQLite`) tarafında çözülür. |
| **4. Sunucu paketlerini (`Microsoft.AspNetCore.App`, EF/Redis/RabbitMQ) mobil uygulamaya sızdırmak** | `OzelDers` projesinde tespit edildiği üzere mobil çalışma zamanını bozar ve emülatörde/cihazda anlık çökmelere neden olur. |
| **5. C# (.NET) process'i içine `PythonNet` ile Python gömmek** | `Translumo` projesinde görüldüğü üzere C# ve CPython GC/threading çarpışması `ExecutionEngineException` sert çökmesi yaratır. Python AI Worker daima ayrı izole process/servis olmalıdır. |
| **6. API anahtarlarını düz metin saklamak veya `GET` DTO'sunda geri döndürmek** | Güvenlik açığıdır. Tüm kullanıcı/sistem anahtarları `IDataProtectionProvider` ile şifrelenir ve arayüze maskelenmiş (`****abcd`) döner. |
| **7. Büyük dosyaları tam `MemoryStream`'e okumak veya `Path` kontrolü olmadan diske yazmak** | 50–100 MB webtoon arşivlerinde sunucu RAM patlamasına (OOM) ve Path Traversal güvenlik açığına yol açar. Daima `Stream` I/O + `Path.GetFullPath(...).StartsWith(root)` kontrolü zorunludur. |
| **8. Koda sabit makine yolu (`D:\...`), sabit LLM model adı veya `localhost` port varsayımı gömmek** | Başka bilgisayara devirde ve fiyat değişikliklerinde (ör. `Gemini 3.8 Flash` 1 Ocak 2027 geçişi) sistemi kırar. |
| **9. Test yazmadan ilerlemek veya tek seferde devasa kod bloğu yazmaya çalışmak** | Araç çökmesine, birikmiş gizli hatalara ve geriye dönük hata ayıklama körlüğüne neden olur. |

---

## Bölüm 2 — Kullanılacak Teknolojiler, Kütüphaneler, AI Modelleri ve Açık Kaynak Referanslar

### 2.1 Çok-Dilli (Polyglot) Teknoloji Yığını (1 Aralık 2026 Güncel)

Her katman, işini en yüksek performansla ve en düşük bakım riskiyle yapan dile atanmıştır:

| Katman | Dil & Ana Çerçeve | Seçilen Kütüphaneler & Araçlar | Neden Bu Seçim? |
| :--- | :--- | :--- | :--- |
| **Core Backend & Orkestrasyon** | **`C# / .NET 10 LTS`** (`10.0.x`) | `ASP.NET Core Web API`, `SignalR`, `EF Core 10`, `MassTransit` + `RabbitMQ`, `StackExchange.Redis`, `Microsoft.Extensions.Http.Resilience`, `FluentValidation`, `Serilog`, `IDataProtectionProvider`, `Google.Apis.Drive.v3` | Geliştirici makinesinde kurulu (`.NET 10.0.403`), 3 yıl LTS desteği, yüksek concurrency, sağlam tip güvenliği ve `VideoOzet` tecrübesiyle hızlı geliştirme. |
| **Veritabanı, Vektör & Depolama** | **`PostgreSQL 16` + `Redis 7` + `MinIO/R2`** | `pgvector`, `pg_trgm`, `Redis Streams`, `Cloudflare R2` / `MinIO S3`, `Docker 29.8` | Hem ofis PC'de hem bulutta **birebir aynı** altyapı. `pgvector + pg_trgm` ile 200 bölümlük serilerde bile sözlük/bağlam hibrit arama. |
| **AI Görüntü & OCR Worker** | **`Python 3.12`** (`uv`) + **`ONNX Runtime C++ CUDA`** | `onnxruntime-gpu`, `torch`, `opencv-python-headless`, `numpy`, `Pillow`, `skia-python` / `harfbuzz`, `fastapi`, `uvicorn` (NDJSON akışı), `pydantic v2` | Python `3.14` yerine wheel/CUDA uyumu tam olan `3.12`. Ağır tensör işleri altta C++ ONNX Runtime CUDA'da koşar; Python yalnızca ince orkestrator olarak kalır. |
| **Web & Masaüstü Uygulaması** | **`Angular 22.3.x`** (TypeScript) + **`Rust` (`Tauri 2.13.x`)** | Angular Signals, Signal Forms, Tailwind CSS, `@microsoft/signalr`; Rust: `tauri 2.13`, `windows-capture` (WGC), `windows` crate (`WS_EX_LAYERED \| WS_EX_TRANSPARENT`), `wry`/`tao` WebView2 | Eklentisiz `WebView2` ağ/DOM yakalama, 60 fps `WGC` tıklama-geçiren bağımsız ekran çevirici ve ~15 MB hafif kurulum. |
| **Mobil Uygulama (Android & iOS)** | **`Flutter 3.50.1`** (`Dart 3.14`) + **Native `Kotlin` & `Swift`** | `riverpod`, `drift` (yerel SQLite WAL), `dio`, `google_mlkit_text_recognition`, `FFIgen`/`JNIgen`; Android: `MediaProjection`, `SYSTEM_ALERT_WINDOW`, `WebView`, `onnxruntime-android`, SAF; iOS: `WKWebView`, `Safari Web Extension`, `Share Extension`, `onnxruntime-objc` | `Mangayomi` ile kanıtlanmış sıfır-OOM 120 fps dikey şerit okuma (`Impeller` + `ListView.builder`). Ağır OS API'leri saf Kotlin/Swift'te yazılır; `OzelDers` MAUI çökmesi yaşanmaz. |
| **Ortak Yakalama Çekirdeği** | **`TypeScript 5.x` + `Vitest`** | Saf tarayıcı DOM/Network/Scroll JS enjeksiyon paketi (`esbuild` ile tek IIFE bundle) | Hem Masaüstü `Tauri WebView2` hem Mobil `Android WebView / iOS WKWebView` içine enjekte edilen **tek kaynak** yakalama motoru. |

---

### 2.2 Güncel AI Modelleri Kataloğu ve Fiyat/Performans Tablosu

**Ana Kural:** Sistemdeki 6 aşamanın hiçbiri sabit bir modele kilitlenmez. Aşağıdaki modeller `ModelRegistry` içinde ön tanımlı gelir; kullanıcı ayarlardan dilediği modeli, özel proxy (`BaseUrl`) veya kendi API anahtarını seçebilir.

#### A. Görüntü İşleme Modelleri (`\$0` API — Yerel/Sunucu GPU veya Mobil Cihaz İçi)

| Aşama | Seçenekler (Ayardan Seçilebilir) | Teknik & Donanım Notu |
| :--- | :--- | :--- |
| **1. Metin & Balon Tespiti** | **1) `YOLO26` + `comic-text-detector` (ONNX)** *(Önerilen)*<br>**2) `RT-DETR` balon dedektörü**<br>**3) Mobil Direct Mode:** `Google ML Kit v2` kutuları / `YOLO26-nano` | `YOLO26` (NMS-free end-to-end) 2026'da *Manga109*'da `RT-DETR-L`'yi geçti; `CTD` balon poligonu + harf maskesini ~1.0–1.8 GB VRAM'de 20–50 ms'de verir. |
| **2. OCR (`ko`, `ja`, `en`)** | **1) `PaddleOCR-VL v1.6 (~0.9B)`** *(Birincil KO/EN/JA)*<br>**2) `GLM-OCR (~0.9B)`** *(Çok hızlı alternatif)*<br>**3) `manga-ocr-nar-small`** *(JA dikey/furigana uzmanı, `<%2` CER)*<br>**4) `Qwen3-VL` / Gemini Vision** *(Zor el yazısı SFX fallback)*<br>**5) Mobil Direct Mode:** `Google ML Kit Text Recognition v2` (`korean`, `japanese`, `latin`) | `PaddleOCR-VL v1.6` <1 GB VRAM ile hız/kalite lideridir. `DeepSeek-OCR` tablo/belge formatına zorladığı ve webtoon balonlarını kırdığı için tercih edilmedi. |
| **3. Görsel Temizleme (Inpainting)** | **1) Düz-Balon Hızlı Dolgu** (`< 2 ms`, varyans düşükse)<br>**2) `LaMa` (`AnimeMangaInpainting` ONNX)** *(Ana temizleyici)*<br>**3) `FLUX.1-Fill` / `FLUX Kontext`** *(Ultra-Kalite karakter üstü SFX)*<br>**4) Mobil Direct Mode:** Düz-Balon + `ONNX Mobile LaMa (512×512 INT8)` | Balonların ~%65–70'inde düz dolgu GPU maliyetini sıfırlar; dokulu/çizimli alanlarda `LaMa` (Fast Fourier Convolutions) tarama çizgilerini kusursuz tamamlar. |

#### B. Çeviri & Sözlük LLM'leri (1 Aralık 2026 Güncel 1M Token Fiyatları)

| Sağlayıcı & Model | Girdi | Cache Hit | Çıktı | Önerilen Profil / Not |
| :--- | :---: | :---: | :---: | :--- |
| **`Gemini 3.8 Flash`** *(Birincil Tercih)* | `\$0.75` | `\$0.075` | `\$3.75` | Canlı & Stüdyo dengesi için ana model *(Not: 1 Ocak 2027'de resmi fiyat 2x'e çıkacak; proxy'de ücretsiz kota ile birincil).* |
| **`Gemini 3.5 Flash-Lite`** *(Alt Sınır)* | `\$0.30` | `\$0.03` | `\$2.50` | En hızlı/ekonomik Gemini 3.5+ taban sınırı. |
| **`Gemini 4 Hydrogen`** *(Free Tier var)* | `\$1.50` | `\$0.075` | `\$7.50` | Yeni nesil Gemini 4 dengeli katman. |
| **`Gemini 4 Neon`** | `\$3.00` | `\$0.15` | `\$15.00` | Üst seviye bağlamsal çeviri & karmaşık diyaloglar. |
| **`Gemini 4 Argon / Carbon`** | `\$4.00` | `\$0.20` | `\$20.00` | Amiral gemisi (1 Aralık 2026 standart fiyat; Batch API'de %50 indirim). |
| **`TranslateGemma 4B / 12B / 27B`** *(Yerel `\$0`)* | **`\$0`** | **`\$0`** | **`\$0`** | Google'ın `ko-KR`, `ja-JP`, `tr-TR` için RL ile eğittiği açık model: `4B` (Q4 ~3 GB VRAM — GTX 1650 uyumlu), `12B` (~8 GB VRAM, Gemma 3 27B'den iyi!). |
| **`Gemma 4` (`E2B`, `E4B`, `12B`, `26B MoE`)** *(Yerel `\$0`)* | **`\$0`** | **`\$0`** | **`\$0`** | Uç cihaz / yerel Ollama çevirisi ve özetleme için. |
| **`Qwen3.7-Flash` / `Qwen3.8-Flash`** | `\$0.03` / `\$0.15` | `\$0.003` / `\$0.015` | `\$0.13` / `\$0.47` | Piyasanın en ucuz yüksek CJK performanslı canlı çeviri seçenekleri. |
| **`DeepSeek V4.1 Flash`** *(Off-Peak)* | `\$0.15` | **`\$0.003`** | `\$0.60` | **Seri Kelime Havuzu Prompt Cache** ile neredeyse bedava girdi maliyeti. |
| **`DeepSeek V4 Pro`** *(Off-Peak)* | `\$0.66` | `\$0.022` | `\$1.98` | Uygun fiyatlı edebi stüdyo çevirisi. |
| **`GPT-6 Luna`** / **`GPT-6.2 Sol`** | `\$0.10` / `\$2.00` | `\$0.01` / `\$0.10` | `\$0.50` / `\$10.00` | Bütçe (`Luna`) ve yüksek edebi kalite (`Sol`) OpenAI seçenekleri. |
| **`Claude Haiku 5.5`** / **`Sonnet 5.5`** | `\$0.10` / `\$2.00` | İndirimli | `\$0.50` / `\$10.00` | Doğal Türkçe diyalog tonu ve 1M bağlam penceresi. |

#### C. Yerel Antigravity Proxy (`http://127.0.0.1:8045/v1`) Canlı Doğrulama Sonuçları (1 Aralık 2026)
Geliştirme makinesindeki aktif yerel proxy üzerinde `/v1/models` sorgusu ve canlı tamamlama testiyle doğrulanan model ID'leri:

| Proxy Model ID (`id`) | Canlı Test Durumu | Kullanım Notu |
| :--- | :---: | :--- |
| **`gemini-3.8-flash-tiered`** | **✅ `OK` (Hızlı)** | Varsayılan canlı ve test çeviri modeli (ücretsiz/proxy kotasıyla birincil). |
| **`gemini-3.5-flash-lite`** | **✅ `OK` (Hızlı)** | Taban hız/ekonomi Gemini 3.5+ modeli. |
| **`claude-sonnet-5-5-medium`** | **✅ `OK`** | Doğrulanan alternatif yüksek edebi kalite modeli. |
| **`claude-opus-5-5-medium`** | **✅ `OK` (`1285 ms`)** | Doğrulanan ağır muhakeme / kalite kontrol (QC) alternatifi. |
| `gemini-3.8-flash-low` / `-medium` / `-high` | ⚠️ `400` / `403` | Proxy protokol kısıtı nedeniyle canlı probe gerektirir (`UnifiedLlmClient` HTTP 400 otomatik parametre temizliği + `settings/test` doğrulaması bu yüzden zorunludur). |
| `gemini-4-argon-low` / `-medium` / `-high` | ⚠️ Zaman Aşımı (`>25 sn`) | Düşünme tokenı maliyeti/gecikmesi yüksek; canlı çeviride değil yalnızca toplu arka plan işlerinde veya kullanıcı özel seçimiyle kullanılmalı. |
| `gpt-oss-120b-medium` | ⚠️ `429` Kota | Geçici hız sınırı; ayardan seçilebilir ikincil seçenek. |

---

### 2.3 Açık Kaynak Projeler ve Önceki Projelerimizden Alınan Mimariler

| Referans Kaynak | Alınan Doğru Mimari / Fikir | Tespit Edilen Hata / Bizde Nasıl Düzeltildi? |
| :--- | :--- | :--- |
| **`VideoOzet`** (`Muhammed-KRM`) | 3 katmanlı `AiProviderSettingsService`, aşama bazlı model yönlendirme, `AllowFallbackToSecondaryProvider` kilidi, özel proxy `/models` çekme, `<think>` temizliği + HTTP 400 otomatik uyum + `finish_reason=length` devamı, `PipelineStateTracker` 15s Heartbeat + Zombi Kurtarma, `ConsumerFailureGuard`, `pgvector + pg_trgm` RRF arama, `DeterministicClaimScanner` fikri. | 1) `StandaloneMode` çift-DB (`SQLite` vs `PostgreSQL`) çakışması kaldırıldı → Tek `PostgreSQL` sunucu + saf istemci `Direct Mode`.<br>2) API anahtarları `IDataProtectionProvider` ile şifrelenir ve maskeli döner.<br>3) `PipelineHub` `[Authorize]` + grup bazlı.<br>4) `MemoryStream` yerine `Stream` I/O + Path Traversal koruması.<br>5) `IHttpClientFactory` ve temiz EF Core migration. |
| **`OzelDers`** (`Muhammed-KRM`) | `.NET 10` temiz katmanlı backend (`API`, `Business`, `Data`, `Worker`) ve yüksek ölçekli altyapı. | `SharedUI` içine `Microsoft.AspNetCore.App` ve ORM sızdığı için MAUI Android çöktü → Mobil istemciyi `Flutter 3.50` ile %100 izole ettik; debug `network_security_config.xml` ile cleartext HTTP hatasını çözdük. |
| **`Stratocraft`** (`d:\oyun\DURUM_VE_DEVIR.md`) | Çok ajanlı çalışma disiplini, faz/devir numaralı canlı `DURUM_VE_DEVIR.md` devir teslim raporu ve `quality-gate.ps1` kalite kapısı. | Her faz ve önemli adımda bilgisayarlar arası kesintisiz devamlılık için zorunlu devir + `git commit` + `git push` protokolü doğrudan uyarlandı. |
| **`Koharu` (`koharu.rs`)** | `ONNX Runtime` + `Tauri` + tahribatsız katmanlı proje formatı (balonların sonradan elle düzenlenebilmesi). | Çok kullanıcılı kuyruk, tarayıcı yakalama ve mobil destek eklendi. |
| **`Mangayomi`** | `Flutter + Rust` ile iOS/Android'de sıfır-OOM 120 fps dikey okuyucu. | Üzerine `Kotlin` `MediaProjection` Bubble Translate ve `Direct/Server` çift modlu AI eklendi. |
| **`SmartStitch` & `Translumo`** | Satır varyansı bazlı oluk kesimi; Windows `WGC` + tıklama-geçiren `WS_EX_LAYERED \| WS_EX_TRANSPARENT` şeffaf overlay. | `Translumo`'daki `PythonNet` C#-Python aynı-process çökmesi → tamamen ayrı HTTP/Redis process izolasyonuyla çözüldü. |
| **`manga-image-translator` & `BallonsTranslator` + Sahne Metni Stil Ayrıştırma (2025–2026)** | Harf çekirdek maskesi üzerinde `LAB K-Means` ile `fg_color` çıkarımı, morfolojik halka (`dilate - mask`) + `distanceTransform` ile dış kontur (`stroke_color`, `stroke_width`) ve harf kalınlığı (`Bold/Light`) ölçümü, `minAreaRect` açılı metin döndürme, 6'lı balon/sistem-penceresi/serbest-metin sınıflandırması ve stil vektörüyle font arketipi eşleştirme. | İngilizce/Japonca çizgi roman fontlarında Türkçe `ğ, Ğ, ş, Ş, ı, İ` eksik kalıp `□` kutucuk basması ve difüzyon tabanlı metin üreteçlerinin (`DiffSTE` vb.) uzun Türkçe kelimelerde harf bozması + 8–12 GB VRAM tüketmesi → `< 5 ms` morfolojik renk/kontur/kalınlık/eğim çıkarımı + hafif ONNX stil sınıflandırıcı + `%100` Türkçe glif doğrulamalı 8 arketip vektörel font ailesi + 2x supersampled RGBA katmanlı render (4 GB GTX 1650 & mobil uyumlu). |

---

## Bölüm 3 — Proje Mimarisi, Eksiksiz Dosya Yapısı, Haberleşme, Log ve Güvenlik

### 3.1 Genel Mimari Desenler ve İsimlendirme Standartları

1. **Modüler Monorepo + Clean Architecture (Backend):**
   - `Domain` (sıfır dış bağımlılık: Entity'ler, Value Object'ler, Domain Olayları) → `Application` (Use Case'ler, Arayüzler, FluentValidation, `DiagnosticLog` dekoratörleri) → `Infrastructure` (PostgreSQL/EF Core, Redis, RabbitMQ, MinIO/Drive/Yerel Disk, Şifreli Ayarlar, LLM Adaptörleri) → `Api` & `Worker` (İnce sunum ve tüketici katmanı).
2. **Hexagonal (Ports & Adapters) AI İşlem Hattı (`ai-worker`):**
   - Her AI adımı (`Stitcher`, `Detector`, `OcrEngine`, `Inpainter`, `Typesetter`) ortak soyut arayüzleri uygular; model değişikliği sadece config ile yapılır.
3. **İstemci Çift-Kip Stratejisi (`ITranslationBackend`):**
   - Mobil/Masaüstü arayüz katmanı işini doğrudan `DirectModeBackend` (cihaz içi ML Kit/ONNX + doğrudan LLM API + yerel SQLite) veya `ServerModeBackend` (REST + SignalR) arayüzü üzerinden yapar; UI bileşeni hangi modda çalıştığını bilmez.
4. **İsimlendirme Standartları:**
   - **C# (`.NET 10`):** `PascalCase` dosya/sınıf/metot; arayüzler `I...`; asenkron metotlar `...Async`; DTO'lar `...Dto` / `...Request` / `...Response`.
   - **Python (`3.12`):** `snake_case` dosya/fonksiyon; `PascalCase` Pydantic şema/sınıf; tip anotasyonu (`from __future__ import annotations`) zorunlu.
   - **TypeScript (`Angular 22` & `universal-capture`):** `kebab-case` dosya (`dom-ranker.ts`, `settings-modal.component.ts`); `PascalCase` sınıf/arayüz.
   - **Rust (`Tauri 2.13`):** `snake_case` modül/fonksiyon (`wgc_capture.rs`); `PascalCase` struct/enum.
   - **Dart (`Flutter 3.50`), Kotlin, Swift:** `snake_case.dart` (Dart), `PascalCase.kt` (Kotlin), `PascalCase.swift` (Swift).

---

### 3.2 Eksiksiz Monorepo Klasör ve Dosya Yapısı (Tek Tek Açıklamalı)

#### A. Kök Dizin, Dokümantasyon ve Altyapı (`/` ve `infra/`)
```text
d:\wbtoon\
├── DURUM_VE_DEVIR.md                     # Her faz/alt-faz sonunda guncellenen tek canli devir teslim ve Git durum raporu
├── README.md                             # Hizli kurulum, ofis/ev baslatma komutlari ve mimari ozet
├── baslat.bat                            # Tek tikla Wbtoon baslatici: .env yukler, Docker (5435/6382/5675/9020) + .NET API (5301) + AI Worker (5305) + UI (4400) acar
├── durdur.bat                            # Guvenli durdurucu: YALNIZCA Wbtoon-* pencerelerini/konteynerlerini kapatir (OtoEdit/VideoOzet/SesliKitap'a dokunmaz)
├── docker-compose.dev.yml                # Cakismasiz portlarla Wbtoon PostgreSQL 16 (pgvector), Redis 7, RabbitMQ 3 ve MinIO servisleri
├── .env.example                          # Cakismasiz portlar, DB/MinIO/RabbitMQ ve Antigravity proxy sablonu (gercek anahtar icermez)
├── .gitignore                            # bin, obj, node_modules, .venv, *.onnx, .env, ai_provider_settings*.json ve yerel DB dosyalarini dislar
├── .editorconfig                         # Tum diller (C#, Py, TS, Rust, Dart) icin tek girinti ve satir sonu standardi
├── docs\
│   └── DOK4_ADIM_ADIM_GELISTIRME_PLANI.md # Tek yetkili ana mimari ve gelistirme dokumani (bu dosya)
└── infra\
    ├── Dockerfile.api                    # .NET 10 ASP.NET Core API cok asamali uretim imaji
    ├── Dockerfile.worker                 # .NET 10 MassTransit Worker uretim imaji
    ├── Dockerfile.ai-worker-cpu          # Python 3.12 + ONNX Runtime CPU test/CI imaji
    ├── Dockerfile.ai-worker-cuda         # Python 3.12 + CUDA 12.x + ONNX GPU / PyTorch uretim ve Modal/RunPod imaji
    └── scripts\
        ├── dev-usb-android.ps1           # Modemsiz ofis gelistirmesi icin "adb reverse tcp:5301 tcp:5301" ve USB debug baglantisini kurar
        ├── verify-vision-models.py       # Python 3.12 + GTX 1650 CUDA/ONNX oturum ve VRAM (<3.5 GB) dogrulama betigi
        ├── verify-llm-models.ps1         # Yerel proxy/LLM uclari icin canli model yanit ve JSON format dogrulama betigi
        ├── quality-gate.ps1              # Tum xUnit, pytest, Vitest, Angular ve Flutter test + lint kapilarini tek seferde kosar
        └── sync-pc.ps1                   # Bilgisayarlar arasi "git pull" / "commit + push" ve DURUM_VE_DEVIR.md teyidini otomatize eder
```

#### B. Core Backend (`.NET 10 LTS` — `src/backend/`)
```text
src\backend\
├── Wbtoon.slnx                                          # Tum .NET 10 projelerini toplayan cozum dosyasi
├── Wbtoon.Domain\
│   ├── Entities\
│   │   ├── User.cs                                      # Kullanici hesabi, rol, abonelik katmani ve hedef dil tercihi
│   │   ├── Series.cs                                    # Webtoon/Manga serisi, kaynak dil, kapak ve depolama hedefi (Disk/Drive/Bulut)
│   │   ├── Chapter.cs                                   # Bolum numarasi, kaynak URL, durum, toplam sayfa ve indirme meta verisi
│   │   ├── ChapterPage.cs                               # Sayfa sirasi (pageIndex), SHA-256, ham/cevrilmis depolama anahtari ve tahribatsiz balon katman JSON'u
│   │   ├── GlossaryTerm.cs                              # Seri ozel kelime havuzu terimi (kaynak, hedef, kategori, kilitli mi, pgvector embedding)
│   │   ├── TranslationJob.cs                            # Ceviri isi durumu, secilen profil (Live/Studio), ilerleme %, heartbeat ve hata ozeti
│   │   ├── DownloadQueueItem.cs                         # Tek/coklu bolum ve coklu seri indirme kuyrugu ogesi, retry sayaci ve yakalama modu
│   │   ├── ImageHashCache.cs                            # SHA-256 + pHash bazli ortak ceviri/maske onbellegi (maliyet sifirlama)
│   │   ├── AiProviderConfig.cs                          # Kullanicinin 6 asamali model, BaseUrl ve sifreli ApiKey ayar kaydi
│   │   └── DiagnosticLogs.cs                            # ExecutionTrace, FunctionStepLog, PipelineStageTelemetry, ExternalApiCallLog, SystemExceptionLog entity'leri
│   └── Enums\
│       ├── JobStatus.cs                                 # Queued, Stitching, Detecting, Ocr, Translating, Inpainting, Typesetting, Completed, Failed
│       ├── StorageTargetType.cs                         # LocalFolder, GoogleDrive, CloudR2Minio
│       └── PipelineStageType.cs                         # Detect, Ocr, Inpaint, LiveLlm, StudioLlm, GlossaryQcLlm
├── Wbtoon.Application\
│   ├── Interfaces\
│   │   ├── IDiagnosticTracer.cs                         # Her fonksiyon adimini, degisken anlik goruntusunu ve hatayi log kanalina atan sozlesme
│   │   ├── IAiProviderSettingsService.cs                # 6 asamali dinamik model ayari, test baglantisi ve maskeli DTO sozlesmesi
│   │   ├── ILlmTranslationClient.cs                     # Gemini/OpenAI/DeepSeek/Qwen/Ollama/Proxy ortak LLM istemci arayuzu
│   │   ├── IPageTranslationService.cs                   # Uctan uca sayfa cevirisi, bolum listesi ve SHA-256 cache orkestrasyon sozlesmesi
│   │   ├── IGlossaryGuardService.cs                     # Ceviri sonrasi kilitli terimleri denetleyen ve yeni terim adayi cikaran arayuz (Faz 3)
│   │   ├── IStorageProvider.cs                          # Stream tabanli yukleme/indirme (LocalFolder, GoogleDrive, MinioR2) ortak arayuzu
│   │   ├── IStorageRouter.cs                            # Seri StorageTargetType secimine gore 3-yonlu depolama yonlendiricisi (Faz 3.2)
│   │   ├── IBatchDownloadOrchestrator.cs                # Toplu indirme kuyrugu (enqueue, pause, resume, retry) sozlesmesi (Faz 3.3)
│   │   ├── IAiWorkerClient.cs                           # Python AI Worker HTTP+NDJSON / Redis istemci arayuzu
│   │   └── IPipelineStateTracker.cs                     # Heartbeat, zombi tespiti ve ilerleme yayin sozlesmesi
│   ├── Services\
│   │   ├── DeterministicGlossaryGuard.cs                # VideoOzet ClaimScanner'dan uyarlanan deterministik karakter/terim tutarlilik denetleyicisi
│   │   ├── GlossaryRetrievalService.cs                  # pgvector + pg_trgm RRF hibrit arama ile yalnizca ilgili terimleri prompt'a ceken servis
│   │   └── BatchDownloadOrchestrator.cs                 # Coklu seri/bolum indirme sirasini, hiz limitini ve hata izolasyonunu yoneten servis
│   └── Validators\
│       ├── AiProviderSettingsValidator.cs               # URL guvenligi (SSRF/CRLF kontrolu) ve gecerli model ID dogrulama kurallari
│       └── ChapterManifestValidator.cs                  # Yakalanan sayfa listesinin sira ve hash butunlugunu dogrular
├── Wbtoon.Infrastructure\
│   ├── Persistence\
│   │   ├── AppDbContext.cs                              # PostgreSQL + pgvector EF Core baglami (ValueGenerated.Never GUID kuraliyla)
│   │   ├── LogDbContext.cs                              # Yuksek hacimli log tablolarini ana is tablolariyla kitlemeden yazan ayrilmis baglam
│   │   ├── EfPageTranslationStore.cs                    # Sayfa cevirisi ve ImageHashCache kaliciligini yoneten EF deposu
│   │   └── Migrations\                                  # Temiz EF Core veritabani goc dosyalari (startup PRAGMA yamasi yok)
│   ├── Diagnostics\
│   │   ├── BoundedDiagnosticTracer.cs                   # Hassas alanlari maskeleyen sifir-blokajli Channel<T> log ureticisi
│   │   └── BackgroundLogFlushService.cs                 # Loglari toplu (batch) PostgreSQL'e yazan; DB dusunce JSONL deadletter'a yedekleyen servis
│   ├── AI\
│   │   ├── AiProviderSettingsService.cs                 # Redis + sifreli JSON + IDataProtectionProvider API anahtari yonetimi
│   │   ├── UnifiedLlmClient.cs                          # IHttpClientFactory + Http.Resilience + <think> temizleme + HTTP 400 uyum + length devam ettirme
│   │   ├── ModelCatalogRegistry.cs                      # 1 Aralik 2026 guncel Gemini/Qwen/DeepSeek/GPT-6/Claude/TranslateGemma varsayilan katalogu
│   │   └── PythonAiWorkerClient.cs                      # Python 3.12 AI Worker (/v1/analyze, /v1/render) HTTP istemcisi ve trace koprusu
│   ├── Services\
│   │   └── PageTranslationService.cs                    # SHA-256 cache + Analyze -> LLM -> Render + DB kayit orkestratoru
│   ├── Messaging\
│   │   ├── PipelineHub.cs                               # SignalR /hubs/pipeline grup tabanli ilerleme yayin hub'i
│   │   ├── MassTransitSetup.cs                          # RabbitMQ kuyruk yapilandirmasi, exponential retry ve concurrency limitleri (Faz 3)
│   │   └── PipelineStateTracker.cs                      # 15sn PeriodicTimer heartbeat + RabbitMQ kuyruk sorgulu zombi tespiti (Faz 3)
│   └── Storage\
│       ├── StorageRouter.cs                             # LocalFolder / GoogleDrive / MinIO-R2 arasinda stream yonlendirme koprusu (Faz 3.2)
│       ├── MinioR2StorageProvider.cs                    # Stream bazli S3 / MinIO / Cloudflare R2 yukleme ve stream okuma saglayicisi
│       ├── GoogleDriveStorageProvider.cs                # OAuth2 ile kullanicinin belirledigi Google Drive klasorune stream yukleme saglayicisi
│       └── SafeLocalStorageProvider.cs                  # Path.GetFullPath().StartsWith(root) kilidiyle guvenli yerel klasor yazicisi
├── Wbtoon.Api\
│   ├── Program.cs                                       # DI, JsonStringEnumConverter, JWT/Swagger, CORS ve SignalR giris noktasi
│   ├── Controllers\
│   │   ├── AuthController.cs                            # Kayit, giris, JWT yenileme ve Google Drive OAuth2 callback (Faz 3+)
│   │   ├── SettingsController.cs                        # GET/PUT 6 asamali model ayarlari, canli /models listeleme ve baglanti testi
│   │   ├── TranslateController.cs                       # POST /api/v1/translate/pages, GET /chapters, GET /chapters/{id}, GET /storage/{*key}
│   │   ├── SeriesController.cs                          # Seri CRUD, bolum listesi ve seri kelime havuzu (Glossary) yonetimi (Faz 3)
│   │   ├── DownloadsController.cs                       # Tek/toplu bolum indirme manifesti gonderimi, duraklat/devam et/yeniden dene (Faz 3/5)
│   │   ├── JobsController.cs                            # Ceviri isi baslatma, durum sorgulama ve zombi kurtarma uclari (Faz 3)
│   │   └── DiagnosticsController.cs                     # Gelistirici/Admin icin DB hata, fonksiyon trace ve VRAM/API maliyet izleme paneli API'si
│   └── Middleware\
│       └── GlobalExceptionMiddleware.cs                 # Tum API istisnalarini maskeleyip LogDbContext'e kaydeden ara yazilim
│   # (Not: PipelineHub.cs -> Wbtoon.Infrastructure\Messaging\PipelineHub.cs altinda konumludur)
├── Wbtoon.Worker\
│   ├── Program.cs                                       # MassTransit Consumer hostu
│   ├── Services\
│   │   └── ConsumerFailureGuard.cs                      # Hata durumunda ChangeTracker.Clear() ile zehirli retry dongusunu kesen koruyucu
│   └── Consumers\
│       ├── ChapterTranslateConsumer.cs                  # Python AI Worker (Stitch->Detect->OCR) + LLM Sozluklu Ceviri + Inpaint/Typeset orkestratoru
│       ├── GlossaryExtractConsumer.cs                   # Bolum sonunda yeni karakter/yetenek terimlerini otomatik cikarip havuza ekler
│       └── StorageSyncConsumer.cs                       # Cevrilmis ciktilari secilen hedefe (Drive / R2 / Yerel) aktarir
└── tests\
    ├── Wbtoon.UnitTests\                                # DeterministicGlossaryGuard, Settings maskeleme, SafeLocalStorage, UnifiedLlmClient testleri
    └── Wbtoon.IntegrationTests\                         # Testcontainers (Postgres + Redis + RabbitMQ) ile uc-uca kuyruk, DB log ve cache testleri
```

#### C. AI Görüntü & OCR Worker (`Python 3.12` — `src/ai-worker/`)
```text
src\ai-worker\
├── pyproject.toml                                       # requires-python = ">=3.11,<3.13"; uv ile kilitli bagimliliklar
├── wbtoon_ai\
│   ├── config.py                                        # LOW_VRAM_MODE (4 GB GTX 1650 vs 24 GB Bulut), model dosya yollari, port ayarlari
│   ├── schemas.py                                       # Pydantic v2 kontratlari: PageInput, TextBlock, PipelineProfile, StageTelemetry
│   ├── core\
│   │   ├── vram_manager.py                              # GPU_LOCK + 4 GB VRAM sirali ONNX oturum yukleme/bosaltma yoneticisi
│   │   ├── tracer.py                                    # @trace_step dekoratoru: fonksiyon suresi, degisken ozeti, RAM/VRAM olcup NDJSON/API'ye basar
│   │   └── model_downloader.py                          # Ilk acilista ONNX agirliklarini (YOLO26, CTD, PaddleOCR-VL, LaMa) SHA-256 dogrulamali indirir
│   ├── pipeline\
│   │   ├── stitcher.py                                  # SmartStitch (genislik esitleme + birlestirme) & SmartSplit (satir varyansi ile oluk kesme)
│   │   ├── detector.py                                  # Balon poligonu, cok-satirli paragraf birlestirme (_merge_bubble_lines), harf maskesi ve varyans analizi
│   │   ├── ocr_router.py                                # Secilen motora gore OCR yonlendirmesi + site filigran/URL koruma filtresi (is_watermark_or_url_text)
│   │   ├── style_analyzer.py                            # [Faz 3.4] Harf maskesinden fg_rgb, degrade, stroke_rgb/width, Bold/Italic/aci ve 6 konteyner sinifi cikarimi
│   │   ├── style_renderer.py                            # [Faz 3.4] 2x supersampled RGBA kontur, degrade, golge, dis isima ve acisal dondurme motoru
│   │   ├── font_matcher.py                              # [Faz 3.4] Gorsel stil vektoru + LLM style_hint ile 8 Turkce OFL font arketipi eslestirici
│   │   ├── inpainter.py                                 # Duz-Balon <2ms dolgu + LaMa ONNX (baloncuksuz metinde yalnizca harf iskelet maskesiyle)
│   │   ├── typesetter.py                                # 2x RGBA supersampled renkli/konturlu/egimli/golgeli/isimli Turkce dizgi ve katman JSON'u
│   │   └── orchestrator.py                              # Canli/Studyo analizi (/v1/analyze) ve hibrit render (/v1/render) orkestratoru
│   ├── fonts\                                           # 8 tipografi arketipi (dialogue_sans, shout_action, thought_italic, narration_serif, system_ui, horror_demonic vb.) altinda %100 Turkce glif dogrulamali SIL OFL font paketi
│   └── server.py                                        # FastAPI ic HTTP sunucusu (/health, /v1/analyze, /v1/render)
└── tests\
    ├── test_stitcher.py                                 # Kesilmis balonlu yapay dikey seritlerin oluktan guvenli bolunme testi
    ├── test_vram_manager.py                             # LOW_VRAM_MODE sira degistirmede bellek sizintisi olmadiginin testi
    ├── test_inpainter.py                                # Duz-balon varyans esigi ve LaMa maske onarim testi
    ├── test_typesetter.py                               # Turkce uzun metinlerin balon disina tasmadiginin ve karakterlerin kirilmadiginin testi
    ├── test_orchestrator.py                             # Filigran/URL koruma ve uc-uca analiz/render testi
    └── test_style_cloning.py                            # [Faz 3.4] Kirmizi/mavi renk, kontur kalinligi, Bold/Italic, egik aci ve baloncuksuz free_text testleri
```

#### D. Ortak Evrensel Yakalama Çekirdeği (`TypeScript` — `src/packages/universal-capture/`)
```text
src\packages\universal-capture\
├── package.json                                         # TypeScript + Vitest + esbuild (tek IIFE bundle uretir)
├── src\
│   ├── index.ts                                         # Masaustu (WebView2) ve Mobil (WebView/WKWebView) koprusune tek giris noktasi
│   ├── dom-ranker.ts                                    # Gorselleri ag sirasina gore degil DOM mutlak (rect.top + scrollY) konumuna gore siralar
│   ├── image-filter.ts                                  # Reklam banner, avatar, kucuk ikon ve duplicate (src/hash) eleme kurallari
│   ├── network-hook.ts                                  # fetch/XHR/Image/Canvas yakalama ve blob verisini guvenli aktarma yardimcisi
│   ├── scroll-stitcher.ts                               # Dinamik canvas/lazy-load siteler icin kontrollu otomatik kaydirma + ortusme kontrolu
│   ├── chapter-link-detector.ts                         # Seri sayfasindaki tekrarlayan bolum link desenlerini (/ch-1, /ep-2) sezgisel algilar
│   ├── element-picker.ts                                # Otomatik bulunamayan sitede kullanicinin 1-2 dokunusuyla CSS secici kurali ureten arac
│   └── safety-guard.ts                                  # CAPTCHA / Cloudflare dogrulama / Paywall tespit edince otomasyonu aninda durdurur
└── tests\
    ├── dom-ranker.spec.ts                               # Ters sirada yuklenen lazy-load gorsellerin dogru Y sirasina dizildigi testi
    └── chapter-detector.spec.ts                         # Farkli HTML seri sablonlarinda bolum listesi cikarma testi
```

#### E. Web & Bağımsız Masaüstü Uygulaması (`Angular 22.3` + `Tauri 2.13` — `src/web-desktop/`)
```text
src\web-desktop\
├── angular.json / package.json                          # Angular 22.3 + Tailwind CSS + SignalR + @tauri-apps/api
├── src\app\
│   ├── core\
│   │   ├── models\
│   │   │   └── wbtoon.models.ts                         # Backend DTO ve TextLayer normalizasyon sozlesmeleri
│   │   └── services\
│   │       ├── api-client.service.ts                    # Backend URL (Bulut / Yerel), sayfa yukleme, bolum ve depolama istemcisi
│   │       ├── signalr.service.ts                       # /hubs/pipeline grup aboneligi ve canli JobProgressUpdated Signal'lari
│   │       ├── settings.service.ts                      # 6 asamali model ayarlari, canli /models arama ve baglanti testi
│   │       ├── glossary-queue.service.ts                # Seri sozlugu, 3-yonlu depolama, heartbeat isleri ve indirme kuyrugu istemcisi
│   │       └── diagnostic-log.service.ts                # Trace/Telemetry/Exception sorgulari ve istemci olay raporu
│   └── features\
│       ├── home\home-hub.component.ts                   # [Faz 5.5] Ilk giris "Ne Yapmak Istiyorsun?" 3'lu gorev merkezi & son bolumler
│       ├── library\library.component.ts                 # Kayitli seri/bolum listesi ve arama
│       ├── browser-workspace\browser-workspace.component.ts # [Faz 5.3] Masaustu gomulu tarayici, CSS picker & sirali indirme kuyrugu
│       ├── glossary\glossary.component.ts               # Seri kelime havuzu CRUD, kilitli guard terimleri, JSON ic/dis aktarim & 3-yonlu depolama
│       ├── queue\queue.component.ts                     # Heartbeat isleri, zombi kurtarma ve duraklat/devam/tekrar indirme kuyrugu
│       ├── reader\
│       │   ├── webtoon-viewer.component.ts              # 0px bosluklu dikey okuyucu + Orijinal/Turkce/Yan Yana + balon katman denetleyicisi
│       │   └── translate-studio.component.ts            # Surukle-birak yukleyici + canli SignalR ilerleme + anlik render onizleme
│       ├── settings\settings.component.ts               # 6 asamali model, ozel BaseUrl proxy ve on-ayar (Flash/Gemini4) ekrani
│       └── diagnostics\diagnostics.component.ts         # Gelistirici DB Trace/Step/Exception/VRAM/Maliyet izleme ekrani
│       # (Faz 3/5/6 eklentileri: browser-workspace/, screen-translator/, glossary/, src-tauri/)
└── src-tauri\
    ├── Cargo.toml                                       # tauri 2.13, windows-capture, windows crate, reqwest, tokio
    └── src\
        ├── main.rs                                      # Tauri uygulamasini, komutlari ve sistem tepsisini (tray) baslatir
        ├── wgc_capture.rs                               # Windows Graphics Capture (WGC) + PerMonitorV2 DPI farkindalikli hizli ekran goruntusu
        ├── transparent_overlay.rs                       # WS_EX_LAYERED | WS_EX_TRANSPARENT tiklamayi alttaki tarayiciya geciren seffaf pencere
        ├── webview_interceptor.rs                       # Gomulu WebView2 icinde ag yanitlarindan gorsel yakalama ve universal-capture.js enjeksiyonu
        └── local_fs.rs                                  # Kullanicinin sectigi tam PC klasorune stream yazma ve yerel dosya indeksleme
```

#### F. Mobil Uygulama (`Flutter 3.50` + Native `Kotlin` & `Swift` — `src/mobile/`)
```text
src\mobile\
├── pubspec.yaml                                         # Flutter 3.50.1, riverpod, sqlite3 (WAL), dio, google_mlkit_text_recognition, archive, image
├── lib\
│   ├── main.dart                                        # Global hata yakalayici (runZonedGuarded -> LocalDiagnosticLogs) ve 5 sekmeli kabuk
│   ├── core\
│   │   ├── models\
│   │   │   └── mobile_models.dart                       # TranslationMode (direct/server), 6-asamali ayar, katman & teşhis modelleri
│   │   ├── state\
│   │   │   └── mobile_providers.dart                    # Riverpod Direct/Server backend, okuma oturumu ve Gemini 4/3.8 Flash on-ayar saglayicilari
│   │   ├── backend\
│   │   │   ├── translation_backend.dart                 # ITranslationBackend soyut arayuzu (arayuz hangi modda oldugunu bilmez)
│   │   │   ├── direct_mode_backend.dart                 # Sunucusuz Mod ($0/ay): ML Kit v2 + OnnxMobileInpainter + direkt LLM + Canvas Typesetter
│   │   │   └── server_mode_backend.dart                 # Sunucu Modu: .NET 10 API (USB adb reverse / VPS) istemcisi
│   │   ├── storage\
│   │   │   ├── local_db.dart                            # SQLite WAL: Yerel seri, bolum, sozluk, SHA-256 cache ve LocalDiagnosticLogs
│   │   │   ├── secret_masker.dart                       # Log yazilmadan once API/Bearer anahtarlarini maskeleyen yardimci
│   │   │   ├── cbz_archive_loader.dart                  # .cbz / .zip cizgi roman arsivlerinden sirali sayfa okuyucu
│   │   │   ├── folder_storage.dart                    # Uygulama klasoru / Android SAF / Google Drive 3-yonlu yonlendirici
│   │   │   └── google_drive_client.dart                 # Mobilden dogrudan Google Drive API ile secilen klasore yedekleme/indirme
│   │   ├── vision\
│   │   │   ├── mobile_ocr_and_style.dart                # ML Kit v2 OCR koprusu, URL/filigran koruyucu ve piksel stil cikarici
│   │   │   └── mobile_inpainter_typesetter.dart         # Duz-balon / INT8 LaMa koprusu / yama onarimi ve Canvas Turkce typesetter
│   │   └── llm\
│   │       └── direct_llm_client.dart                   # Direct Mode'da Gemini/Proxy/OpenAI/DeepSeek + `<think>` temizligi + sozluk guard
│   ├── features\
│   │   ├── browser\mobile_browser_screen.dart           # [Faz 5.2] Uygulama ici tarayici (Google acilis, canli yakalama, element picker, kuyruk)
│   │   ├── bubble_control\                              # [Faz 6.1] Android Yuzen Balon izin sihirbazi ve overlay ayarlari
│   │   ├── reader\webtoon_reader_screen.dart            # InteractiveViewer + ListView.builder(scrollCacheExtent) sifir-OOM dikey okuyucu + katmanlar
│   │   ├── library\mobile_library_screen.dart           # Cevrilen seri listesi & 3-yonlu mobil depolama secici
│   │   ├── glossary\mobile_glossary_screen.dart         # Seri kelime havuzu CRUD & kilitli guard anahtari
│   │   └── settings\mobile_settings_screen.dart         # Direct/Server gecisi, 6 asamali model/proxy ayarlari, diagnostic log disari aktarma
├── android\app\src\main\kotlin\...\
│   ├── MainActivity.kt                                  # Flutter MethodChannel / EventChannel koprusu
│   ├── BubbleOverlayService.kt                          # SYSTEM_ALERT_WINDOW yuzen kontrol balonu + ekran ustu seffaf Turkce metin katmani
│   ├── MediaProjectionCapture.kt                        # Android 14+ uyumlu MediaProjection Foreground Service + ImageReader bitmap yakalama
│   ├── WebViewImageInterceptor.kt                       # Uygulama ici WebView shouldInterceptRequest ag yakalayici + universal-capture.js enjeksiyonu
│   ├── OnnxMobileInpainter.kt                           # onnxruntime-android ile cihaz ici quantized LaMa (512x512 INT8) metin temizleme
│   └── SafFolderWriter.kt                               # Android Storage Access Framework (SAF) ile kullanicinin sectigi herhangi bir klasore yazma
├── android\app\src\debug\res\xml\
│   └── network_security_config.xml                      # Yalnizca Debug derlemede localhost (adb reverse) ve 10.0.2.2 cleartext HTTP izni
└── ios\
    ├── Runner\
    │   ├── WKWebViewBridge.swift                        # WKUserScript ile universal-capture.js enjeksiyonu ve ag/canvas yakalama
    │   └── OnnxMobileInpainter.swift                    # onnxruntime-objc ile iOS cihaz ici LaMa metin temizleme
    ├── SafariExtension\                                 # Safari Web Extension (Safari icinde canli ceviri ve bolum yakalama)
    └── ShareExtension\                                  # iOS Paylas menusu ile diger uygulamalardan URL/gorsel alip aninda cevirme
```

---

### 3.3 Teknoloji Ağacı ↔ Dosya Eşleştirme Matrisi

| Teknoloji / Model | Nerede (Hangi Dosyalarda) Kullanılıyor? |
| :--- | :--- |
| **`.NET 10 LTS` + `EF Core 10` + `SignalR` + `MassTransit`** | `src/backend/Wbtoon.Api/*`, `Wbtoon.Infrastructure/Persistence/*`, `Wbtoon.Worker/Consumers/*` |
| **`PostgreSQL 16` + `pgvector` + `pg_trgm`** | `AppDbContext.cs`, `LogDbContext.cs`, `GlossaryRetrievalService.cs`, `infra/docker-compose.yml` |
| **`Redis 7` (`Streams` + Cache)** | `AiProviderSettingsService.cs`, `PipelineStateTracker.cs`, `TranslateLiveController.cs` |
| **`IDataProtectionProvider` (Şifreli API Anahtarları)** | `AiProviderSettingsService.cs` (anahtar şifreleme) + `SettingsController.cs` (maskeli DTO) |
| **`Google.Apis.Drive.v3` (OAuth2)** | `GoogleDriveStorageProvider.cs` (Backend) + `google_drive_client.dart` (Mobil Direct Mode) |
| **`Python 3.12` + `ONNX Runtime CUDA`** | `src/ai-worker/wbtoon_ai/core/vram_manager.py`, `detector.py`, `ocr_router.py`, `inpainter.py` |
| **`YOLO26` + `comic-text-detector` (ONNX)** | `src/ai-worker/wbtoon_ai/pipeline/detector.py` |
| **`PaddleOCR-VL v1.6` / `GLM-OCR` / `Manga-OCR` / `Qwen3-VL`** | `src/ai-worker/wbtoon_ai/pipeline/ocr_router.py` |
| **`Düz-Balon` + `LaMa` + `FLUX.1-Fill`** | `src/ai-worker/wbtoon_ai/pipeline/inpainter.py` + Mobil `OnnxMobileInpainter.kt` / `.swift` |
| **`Gemini 3.5+ / 3.8 / 4`, `DeepSeek`, `Qwen`, `GPT-6`, `TranslateGemma`** | `UnifiedLlmClient.cs`, `ModelCatalogRegistry.cs`, `direct_llm_client.dart` |
| **`SmartStitch` & `SmartSplit` + Stil Klonlamalı Türkçe Typesetter** | `src/ai-worker/wbtoon_ai/pipeline/stitcher.py`, `style_analyzer.py`, `font_matcher.py`, `typesetter.py`, `fonts/*` |
| **`Angular 22.3` + `Rust (Tauri 2.13)` + `WGC`** | `src/web-desktop/src/app/*`, `src/web-desktop/src-tauri/src/*.rs` |
| **`Flutter 3.50` + `ML Kit v2` + `Drift SQLite WAL`** | `src/mobile/lib/*`, `direct_mode_backend.dart`, `local_db.dart` |
| **`Kotlin MediaProjection` & `Swift WKWebView`** | `src/mobile/android/.../*.kt`, `src/mobile/ios/*/*.swift` |
| **Ortak `TypeScript` DOM/Network Yakalama** | `src/packages/universal-capture/src/*.ts` → `webview_interceptor.rs`, `WebViewImageInterceptor.kt`, `WKWebViewBridge.swift` |

---

### 3.4 Servisler Arası Haberleşme, Ofis Geliştirme Akışı ve `Direct` / `Server` Modları

#### A. Sistem Haberleşme Mimarisi

```mermaid
flowchart TD
    subgraph Clients["Istemci Katmani"]
        Mobile["Flutter 3.50 Mobil App (Android / iOS)"]
        Desktop["Tauri 2.13 + Angular 22.3 Masaustu"]
        Web["Angular 22.3 Web Paneli"]
    end

    Mobile -->|"Direct Mode: 0 Sunucu (ML Kit + ONNX LaMa + Direkt LLM)"| ExtLLM["LLM / Proxy API (Gemini 3.8 / 4 / Qwen / DeepSeek / Ollama)"]
    Mobile -->|"Server Mode: USB adb reverse localhost:5301 veya VPS HTTPS"| API
    Desktop -->|"HTTP REST + SignalR (localhost veya VPS)"| API
    Web -->|"HTTP REST + SignalR"| API

    subgraph Backend[".NET 10 LTS Sunucu Katmani"]
        API["Wbtoon.Api (REST + SignalR + Auth + Settings)"]
        Worker["Wbtoon.Worker (MassTransit Consumers + Heartbeat + GlossaryGuard)"]
        LogBg["BackgroundLogFlushService (Channel -> LogDbContext)"]
    end

    API <-->|"RabbitMQ / MassTransit"| Worker
    API --> LogBg
    Worker --> LogBg
    Worker <-->|"HTTP + NDJSON Stream + GPU_LOCK"| PyAI["Python 3.12 AI GPU Worker (ONNX CUDA)"]
    Worker <--> ExtLLM

    subgraph Data["Veri ve Depolama"]
        PG["PostgreSQL 16 (pgvector + Ana DB + Log Tablolari)"]
        Redis["Redis 7 (Cache + Pipeline Heartbeat)"]
        Storage["IStorageProvider (Secilen Klasor / Google Drive / MinIO-R2)"]
    end

    API --> PG
    Worker --> PG
    LogBg --> PG
    API <--> Redis
    Worker <--> Redis
    API <--> Storage
    Worker <--> Storage
```

#### B. Çoklu Proje Çakışmasız Port Haritası & Ofis Modemsiz Geliştirme Akışı
Aynı makinede paralel geliştirilen diğer projelerle (`OtoEdit`, `VideoOzet`, `SesliKitap`, `oyun`) port çakışmasını %100 önlemek için `Wbtoon` servisleri tamamen ayrılmış port bloğuna yerleştirilmiştir:

| Servis | `OtoEdit` | `VideoOzet` | `SesliKitap` | **`Wbtoon` (Bizim Portlarımız)** |
| :--- | :---: | :---: | :---: | :---: |
| **Angular UI** | `4200` | `4201` | `4300` | **`4400`** |
| **.NET Core API / Swagger** | `5001` | `5002` | `5201` | **`5301`** |
| **Python AI / Sidecar** | — | `5005` | — | **`5305`** |
| **PostgreSQL** | `5432` | `5433` | `5434` | **`5435`** (`wbtoon-dev-postgres`) |
| **Redis** | `6379` | `6380` | `6381` | **`6382`** (`wbtoon-dev-redis`) |
| **RabbitMQ (AMQP / UI)** | `5672 / 15672` | `5673 / 15673` | `5674 / 15674` | **`5675 / 15675`** (`wbtoon-dev-rabbitmq`) |
| **MinIO (S3 / Konsol)** | `9000 / 9001` | `9002 / 9003` | `9010 / 9011` | **`9020 / 9021`** (`wbtoon-dev-minio`) |
| **Antigravity Proxy (Paylaşılan)** | — | `8045` | — | **`8045`** (`http://127.0.0.1:8045/v1`) |

Kurumsal ağda modem ayarı veya port yönlendirme yapılamadığı ve şirket Wi-Fi'sinde istemci izolasyonu olabileceği için geliştirme bağlantısı şu standartlarla kurulur:
1. **Docker Servisleri Sadece `127.0.0.1`'e Bağlanır:** `PostgreSQL (5435)`, `Redis (6382)`, `RabbitMQ (5675/15675)`, `MinIO (9020/9021)` yalnızca `127.0.0.1` üzerinde dinler; kurumsal ağa dışarıdan port açılmaz.
2. **Yerel AI GPU Worker (`GTX 1650`):** Şirket Windows bilgisayarında Docker GPU passthrough gerekirse opsiyoneldir; varsayılan olarak Python 3.12 `.venv` ortamı Windows CUDA sürücüsüyle `127.0.0.1:5305`'te çalışır.
3. **Gerçek Android Telefon Testi (`adb reverse`):** Telefon USB kablosuyla bağlanır ve `infra/scripts/dev-usb-android.ps1` çalıştırılır (`adb reverse tcp:5301 tcp:5301`). Mobil uygulama `http://localhost:5301` adresine istek attığında trafik USB üzerinden doğrudan PC'deki `.NET 10` API'sine akar.
4. **Android Emülatör Testi (`10.0.2.2`):** Yalnızca `android/app/src/debug/res/xml/network_security_config.xml` dosyasında `localhost` ve `10.0.2.2` için cleartext HTTP izni açılır; Release derlemelerde **yalnızca HTTPS** zorunludur (`OzelDers` hatası tekrarlanmaz).
5. **Güvenli `baslat.bat` / `durdur.bat` Kuralı:** `durdur.bat` kesinlikle genel `taskkill /IM dotnet.exe` veya `node.exe` komutu **çalıştırmaz**; yalnızca `Wbtoon.Api.exe`, `Wbtoon.Worker.exe` ve `WINDOWTITLE eq Wbtoon-*` pencerelerini kapatır. Böylece yanında açık olan `OtoEdit` veya `SesliKitap` servisleri etkilenmez.

#### C. Canlı ve Toplu Çeviri İstek Sırası

```mermaid
sequenceDiagram
    autonumber
    actor User as "Kullanici"
    participant App as "Mobil / Masaustu (universal-capture)"
    participant API as ".NET 10 API + DiagnosticTracer"
    participant Cache as "Redis / ImageHashCache"
    participant Worker as "Wbtoon.Worker + Python AI"
    participant LLM as "Secili LLM / Antigravity Proxy"

    User->>App: "Canli Ceviri veya Toplu Bolum Cevirisi Baslat"
    App->>App: "DOM Y-Koordinatina Gore Sirala + SHA-256 Hesapla"
    App->>API: "POST /api/v1/translate/live (veya /jobs/chapter) + TraceId"
    API->>Cache: "SHA-256 + ModelProfil + HedefDil Kontrolu"
    alt "Cache Hit"
        Cache-->>API: "Hazir Katman JSON + Temiz Gorsel"
        API-->>User: "Anlik Sonuc (< 300 ms)"
    else "Cache Miss"
        API->>Worker: "Is Kuyruguna Al (veya Canli Senkron Yurut)"
        Worker->>Worker: "SmartStitch -> Detect (YOLO26/CTD) -> OCR"
        Worker->>LLM: "Sozluk + Baglam + Structured JSON Istegi"
        LLM-->>Worker: "Turkce Ceviri + Yeni Terim Adaylari"
        Worker->>Worker: "DeterministicGlossaryGuard + HybridInpaint + Typeset"
        Worker->>API: "Sonuc + PipelineStageTelemetry + FunctionStepLogs"
        API-->>User: "SignalR Progress %100 (Yalnizca Kullanici Grubu)"
    end
```

---

### 3.5 Veritabanı Şeması ve Çok Gelişmiş Veritabanı Log/İzleme Sistemi

#### A. Ana İş ve Derin Log Veritabanı Şeması (`PostgreSQL 16 + pgvector`)

```mermaid
erDiagram
    Users ||--o{ Series : "olusturur"
    Users ||--o{ AiProviderConfigs : "ayarlar"
    Users ||--o{ ExecutionTraces : "tetikler"
    Series ||--o{ Chapters : "icerir"
    Series ||--o{ GlossaryTerms : "kelime havuzu"
    Chapters ||--o{ ChapterPages : "sayfa sirasi"
    Chapters ||--o{ TranslationJobs : "ceviri isi"
    Chapters ||--o| DownloadQueueItems : "indirme kuyrugu"
    ChapterPages }o--o| ImageHashCache : "sha256 onbellek"
    ExecutionTraces ||--o{ FunctionStepLogs : "adim degiskenleri"
    ExecutionTraces ||--o{ PipelineStageTelemetry : "model vram metrik"
    ExecutionTraces ||--o{ ExternalApiCallLogs : "llm api cagrilari"
    ExecutionTraces ||--o{ SystemExceptionLogs : "hatalar"

    ExecutionTraces {
        uuid trace_id PK
        string correlation_id
        uuid user_id
        string client_platform
        string operation_name
        string final_status
        bigint total_duration_ms
        datetime started_at
    }
    FunctionStepLogs {
        bigint id PK
        uuid trace_id FK
        int sequence_no
        string service_name
        string class_name
        string method_name
        jsonb input_args_masked
        jsonb local_vars_snapshot
        jsonb return_summary
        int duration_ms
        int vram_used_mb
        string status
    }
    PipelineStageTelemetry {
        bigint id PK
        uuid trace_id FK
        uuid job_id
        int page_index
        string stage_name
        string model_used
        int bubble_count
        bool cache_hit
        int tokens_in
        int tokens_out
        int latency_ms
    }
    ExternalApiCallLogs {
        bigint id PK
        uuid trace_id FK
        string provider_name
        string endpoint_url
        string model_id
        int http_status_code
        int latency_ms
        int retry_attempt
        string error_snippet
    }
    SystemExceptionLogs {
        uuid id PK
        uuid trace_id FK
        string service_name
        string class_name
        string method_name
        string exception_type
        string message
        text stack_trace
        jsonb variables_at_crash
        jsonb environment_info
        bool is_resolved
        datetime created_at
    }
```

#### B. Çok Gelişmiş Veritabanı Log ve İzleme Sistemi (`DiagnosticLogEngine`) Nasıl Çalışır?
Kullanıcı "her bir hatayı, her bir fonksiyonu, değişkeni ve süreçleri kontrol edip veritabanına kaydeden çok gelişmiş bir log sistemi" talep ettiği için sistem **performansı kilitlemeden** şu 4 katmanla çalışır:
1. **Tek `TraceId` Takibi:** Her kullanıcı isteği (veya mobil işlem) kapıda bir `TraceId` alır; API'den RabbitMQ'ya, oradan Python AI Worker'a kadar `X-Trace-Id` başlığıyla taşınır.
2. **Fonksiyon & Değişken Anlık Görüntüsü (`IDiagnosticTracer` / `@trace_step`):**
   - Önemli her servis ve pipeline metodu, giriş parametrelerini, işlem sırasındaki kritik yerel değişkenleri (ör. `segmentCount`, `detectedBubbles`, `bgVariance`, `selectedModel`, `vramUsedMb`, `glossaryMatchedCount`, `chunkSize`) ve dönüş özetini `FunctionStepLogs` tablosuna yapısal `jsonb` olarak kaydeder.
   - **Güvenlik Maskelemesi:** Log kanalına girmeden önce `ApiKey`, `Authorization`, `Password`, `Cookie`, `Token` anahtarları otomatik olarak `***REDACTED***` ile maskelenir.
3. **Sıfır-Blokajlı Yazma (`BoundedChannel` + `BackgroundLogFlushService`):**
   - Ana iş akışı asla `INSERT INTO FunctionStepLogs` beklemez! Olaylar bellek içi `BoundedChannel<DiagnosticEvent>` kuyruğuna mikrosaniyede bırakılır ve arka plan servisi her 500 ms'de veya 50 kayıtta bir toplu (`AddRangeAsync`) PostgreSQL `LogDbContext`'e yazar.
   - Veritabanı geçici olarak düşerse loglar kaybolmaz; `logs/fallback_deadletter_*.jsonl` dosyasına yazılıp DB dönünce tekrar içeri alınır.
4. **Hata Yakalama & Mobil Yerel Log:**
   - Global Exception Middleware (.NET), ConsumerFailureGuard (Worker), FastAPI Exception Handler (Python) ve `runZonedGuarded` (Flutter) yakalanan her hatayı **o andaki yerel değişken durumu (`variables_at_crash`)** ile `SystemExceptionLogs` tablosuna yazar.
   - Mobil **`Direct Mode`**da sunucu yokken loglar yerel SQLite `LocalDiagnosticLogs` tablosuna yazılır ve kullanıcı istediğinde tek tıkla destek paketi (JSON) olarak dışa aktarabilir veya sunucuya bağlanınca senkronize edebilir.
   - **Saklama Politikası (Retention):** Veritabanının şişmemesi için `FunctionStepLogs` kayıtları yapılandırılabilir süre (ör. `14 gün`, `SystemExceptionLogs` `90 gün`) sonunda otomatik temizlenir.

---

### 3.6 Güvenlik Önlemleri ve Çökme Önleme (`Crash-Proofing`) Stratejileri

| Tehdit / Çökme Riski | Somut Savunma Mekanizması |
| :--- | :--- |
| **API Anahtarı Sızıntısı** | Anahtarlar `IDataProtectionProvider` (üretimde KeyRing + AES-256) ile şifreli saklanır; `SettingsController` `GET` yanıtında anahtarı maskeli (`sk-...9a2f`) döner. |
| **Yetkisiz SignalR / Log Erişimi** | `PipelineHub` ve `DiagnosticsController` `[Authorize]` zorunludur; SignalR yayınları yalnızca kullanıcının kendi `user:{id}` veya `job:{id}` grubuna gider. |
| **Path Traversal & RAM OOM (Dosya)** | `SafeLocalStorageProvider`, `Path.GetFullPath(target).StartsWith(allowedRoot)` doğrulaması yapar; tüm indirme/yüklemeler `MemoryStream` yerine doğrudan `Stream` ile akar. |
| **GTX 1650 (4 GB VRAM) CUDA OOM** | Python `VramBudgetManager`, `LOW_VRAM_MODE=true` iken `GPU_LOCK` altında her aşamadan sonra önceki ONNX GPU oturumunu serbest bırakır (`Detect -> Free -> OCR -> Free -> LaMa`). |
| **Zombi İşler & Sonsuz LLM Döngüsü** | `PipelineStateTracker` 15s heartbeat + 90s TTL ile ölü işleri yakalar; `ConsumerFailureGuard` `ChangeTracker.Clear()` yaparak bozuk kaydın sonsuz retry'a girmesini keser. |
| **LLM JSON / Reasoning / Limit Hataları** | `UnifiedLlmClient`: `<think>` bloklarını sıyırır; `finish_reason=length` ise kaldığı balondan devam ettirir; HTTP 400'de `temperature`/`max_tokens` değerlerini otomatik düşürüp yeniden dener; `AllowFallbackToSecondaryProvider=false` ise sessizce başka sağlayıcıya geçmez. |
| **Mobil Uzun Şerit WebView OOM** | Mobilde okuyucu WebView değil, **`Flutter ListView.builder` + `cacheExtent`** (`Impeller`) kullanır; ekrandan çıkan panellerin GPU dokusu anında boşaltılır. |
| **SSRF & URL Enjeksiyonu** | Kullanıcının girdiği özel proxy `BaseUrl` veya yakalanan indirme URL'leri şema (`http/https`), CRLF ve iç ağ (`169.254.x.x` metadata) kontrolünden geçirilir (`Dev` modda `localhost` izinli). |

---

## Bölüm 4 — Uyulması Gereken Kurallar, SOLID, Güvenli Kod ve AI Çalışma Disiplini

### 4.1 SOLID, Temiz Kod ve Mimari Sınır Kuralları

1. **Tek Sorumluluk İlkesi (`S` - Single Responsibility):**
   - Hiçbir sınıf hem HTTP isteği karşılayıp hem EF Core sorgusu atıp hem de görsel işleyemez. Her dosya tek bir net görev taşır (ör. `SmartStitcher` sadece şerit birleştirir/böler; `HybridInpainter` sadece maske temizler).
   - **Dosya & Metot Boyutu Sınırı:** Bir kod dosyası hedef olarak **`≤ 350–400` satırı**, bir metot **`≤ 50` satırı** aşmamalıdır; büyüyen sınıf alt yardımcı sınıflara bölünür.
2. **Açık/Kapalı İlkesi (`O` - Open/Closed):**
   - Yeni bir LLM sağlayıcısı (`Gemini 4`, `DeepSeek`, `Ollama`), yeni bir OCR motoru (`GLM-OCR`, `Qwen3-VL`) veya yeni bir depolama hedefi (`Dropbox`, `OneDrive`) eklenirken mevcut orkestratör koduna `if/else` yığını eklenmez; yalnızca `ILlmTranslationClient`, `IOcrEngine` veya `IStorageProvider` arayüzünü uygulayan yeni adaptör sınıfı kaydedilir.
3. **Liskov Yerine Geçebilirlik İlkesi (`L` - Liskov Substitution):**
   - Mobilde `DirectModeBackend` ve `ServerModeBackend` aynı `ITranslationBackend` sözleşmesini birebir aynı hata/sonuç tipleriyle uygular; UI veya okuyucu ekranı aktif mod değiştiğinde bozulmaz.
4. **Arayüz Ayrımı İlkesi (`I` - Interface Segregation):**
   - Devasa tek `IBackendService` yerine küçük, amaca özel arayüzler (`IGlossaryService`, `IStorageProvider`, `IDiagnosticTracer`, `IAiProviderSettingsService`) tanımlanır.
5. **Bağımlılıkların Tersine Çevrilmesi İlkesi (`D` - Dependency Inversion):**
   - `Domain` ve `Application` katmanları asla `Npgsql`, `Minio`, `Google.Apis`, `RabbitMQ` gibi altyapı paketlerine bağımlı olmaz; yalnızca arayüzlere dayanır.
6. **Temiz Kod (Clean Code) Zorunlulukları:**
   - **Sıfır Kod Tekrarı (DRY):** Aynı mantık iki yerde yazılmaz; ortak doğrulama/yardımcı fonksiyonlara çıkarılır.
   - **Erken Dönüş (Early Return) & Sığ Yuvalama:** İç içe 3'ten fazla `if` bloğu yerine koruma şartlarıyla (guard clauses) erken dönüş yapılır.
   - **Sıfır `async void` / Sıfır `.Result` / Sıfır `new HttpClient()`:** Tüm ağ ve I/O çağrıları `async/await` + `CancellationToken` + `IHttpClientFactory` ile yapılır.
   - **Sıfır Sabit Makine Yolu:** Hiçbir kaynak kod veya script içine `D:\wbtoon` gibi mutlak yol yazılmaz; daima göreceli yol veya yapılandırma değişkeni kullanılır.

---

### 4.2 Güvenli Kod Yazma Kuralları

1. **Gizli Bilgilerin Korunması:** `.env`, API anahtarları, OAuth client secret'ları ve DB parolaları asla Git'e veya istemci koduna gömülmez.
2. **Log Maskeleme:** `BoundedDiagnosticTracer` ve Python `@trace_step`, veritabanına yazmadan önce `apiKey`, `token`, `authorization`, `password`, `cookie`, `secret` alanlarını otomatik `***REDACTED***` ile değiştirir.
3. **Girdi Doğrulama (Zero Trust):** Tüm API girişleri `FluentValidation` (Backend) veya `Pydantic v2` (Python) ile doğrulanır; dosya yüklemelerinde uzantı + magic-byte (PNG/JPG/WEBP/ZIP) + maksimum boyut kontrolü zorunludur.
4. **Path Traversal ve SSRF Koruması:** Kullanıcı klasörüne yazarken `Path.GetFullPath(targetPath).StartsWith(rootPath)` kontrolü; kullanıcı proxy/indirme URL'lerinde protokol ve iç ağ enjeksiyon kontrolü uygulanır.
5. **Mağaza & Telif Güvenliği:** CAPTCHA/DRM/paywall atlatan hiçbir kod yazılmaz; sistem yalnızca kullanıcının kendi oturumundaki veya kendi sağladığı içerikleri işler.

---

### 4.3 Yapay Zeka Geliştirme, Test, Alt Ajan ve Devir Teslim Disiplini (ZORUNLU İŞLETİM PROTOKOLÜ)

Bu projede kod üretecek her yapay zeka oturumu aşağıdaki **6 zorunlu kurala** harfiyen uymak zorundadır:

#### Kural 1 — Parça Parça (Atomik) Kodlama
- Büyük bir modülü, birden fazla dosyayı veya uzun dökümanı **tek seferde yazmaya çalışmak yasaktır** (yazma aracının çökmesini/kesilmesini önlemek için).
- Her faz alt parçalara (`1.1`, `1.2`, ...), her alt parça da tekil, küçük dosya veya mantıksal blok adımlarına bölünerek yazılır.

#### Kural 2 — Şeffaf Adım Adım İlerleme Bildirimi
- Her dosya okumadan, düzenlemeden veya testten önce kullanıcıya **hangi dosyada hangi fonksiyonu neden yazdığı / incelediği** 1–2 cümleyle açıkça bildirilir.

#### Kural 3 — Zorunlu Birim Test (`Unit Test`) ve Kalite Kapısı
- Yazılan **her sınıf, servis ve pipeline bileşeni** için eşzamanlı olarak birim testi (`xUnit`, `pytest`, `Vitest`, `flutter test`, `cargo test`) yazılır ve çalıştırılır.
- **Kırmızı Test Kilidi:** Mevcut veya yeni yazılan testlerden tek biri bile başarısız olursa (`FAILED`) bir sonraki parçaya **kesinlikle geçilmez**; önce hata düzeltilip tüm testler `PASS` olana kadar beklenir.
- Her alt faz kapanışında `infra/scripts/quality-gate.ps1` çalıştırılarak sıfır uyarı / sıfır hata doğrulanır.

#### Kural 4 — Zorunlu Veritabanı Log Entegrasyonu
- Yeni yazılan her iş servisi, controller, consumer ve Python pipeline adımı `IDiagnosticTracer` / `@trace_step` ile sarılır; böylece fonksiyon adı, kritik değişken değerleri, süre, VRAM kullanımı ve olası hatalar geliştirme aşamasından itibaren `FunctionStepLogs` ve `SystemExceptionLogs` tablolarına kaydedilir.

#### Kural 5 — İzole Branch'lerde Paralel Alt Ajanlar (`Subagent`), Ajan Haberleşmesi, Görev Bazlı Model Seçimi ve Ayrı Birleştirme Aşama Kuralı
Birden fazla bağımsız bileşen paralel geliştirileceğinde aşağıdaki çalışma protokolü uygulanır:
1. **İzole Çalışma Alanı (Branch / Worktree):** Her alt ajana `invoke_subagent(..., Workspace: "share")` (veya `"branch"`) ile kendi izole dalı/çalışma kopyası verilir. Bir alt ajan, başka bir alt ajanın sorumlu olduğu dosyalara **dokunmaz** (dosya sahipliği kesin çizilir).
2. **Ajanlar Arası Haberleşme:** Ortak DTO, API uç noktası veya JSON kontratı kullanan ajanlar gerekirse `send_message` ile kontrat uyumunu teyit eder.
3. **Ayrı Birleştirme (Integration & Merge) Aşaması:** Tüm alt ajanlar kendi dallarında birim testlerini geçip bitirdikten sonra, **ayrı bir Entegrasyon/Birleştirme Aşamasında (veya özel Birleştirme Ajanı ile)** dallar ana dala birleştirilir, entegrasyon testleri + `quality-gate.ps1` baştan sona çalıştırılır.
4. **Görev Bazlı Model Seçim Matrisi (Her Çağrıda Bilinçli Seçim):**

| İşlem Türü / Alt Ajan Görevi | Seçilecek Geliştirici Modeli | Neden Bu Model? |
| :--- | :---: | :--- |
| **Ağır Mimari, Karmaşık Algoritmalar (`SmartStitch`, `DeterministicGlossaryGuard`, `VramBudgetManager`), Native OS Kancaları (`WGC`, `MediaProjection`) ve Ayrı Birleştirme (Merge) Denetimi** | **`Gemini 4 Argon`** / **`Gemini 4 Carbon (High / Medium)`** | Çok dosyalı bağımlılıkları, concurrency/bellek hatalarını ve merge çakışmalarını hatasız çözmek için en yüksek muhakeme kapasitesi gerekir. |
| **Orta-İleri Kodlama, `.NET 10` Backend/Worker, `Python` AI Orkestrasyonu, `Tauri Rust` & `Flutter` Çekirdek Servisleri** | **`Gemini 4 Neon`** / **`Gemini 4 Carbon (Medium)`** | Üretim kodu kalitesi, SOLID uyumu ve hızlı iterasyon arasında en dengeli katmandır. |
| **Hızlı Standart CRUD, UI Ekranları, Birim Test Paketleri, Konfigürasyon ve Betik Üretimi** | **`Gemini 4 Hydrogen`** / **`Gemini 3.8 Flash`** | Tekrarlı ve net tanımlı şablon/UI/test işlerinde maksimum hız ve düşük maliyet sağlar. |

> *Not: Alt ajan (`invoke_subagent`) çağrılarında sistem arayüzü model parametresi kalıtım (`inherit`) üzerinden ana sohbette seçili olan aktif `Gemini 4 Carbon / Neon / Argon / Hydrogen` modelini devralır; eski nesil `flash_lite` / `pro` isimlendirmeleri kullanılmaz.*

#### Kural 6 — Zorunlu Devir Teslim Dokümanı (`DURUM_VE_DEVIR.md`) + `git commit` + `git push`
- Her fazın (ve kritik alt fazların) hemen ardından, mevcut tüm testler ve kalite kapısı geçildikten sonra:
  1. Kök dizindeki **`DURUM_VE_DEVIR.md`** dosyası (`d:\oyun\DURUM_VE_DEVIR.md` standardıyla) güncellenir (Devir Numarası artırılır, yapılan dosyalar/test sonuçları, açık kalan noktalar ve "Diğer PC'de Sıradaki İlk İş" yazılır).
  2. Anlamlı bir commit mesajıyla `git add` + `git commit` yapılır.
  3. Uzak depoya **`git push`** atılarak herhangi bir başka bilgisayardan oturum açıldığında sıfır kayıpla kalınan yerden devam edilmesi garanti altına alınır.

---

## Bölüm 5 — Fazlara Ayrılmış Adım Adım Geliştirme ve Doğrulama Planı

### 5.1 Faz Bağımlılık Haritası (Faz 0 – Faz 8)

```mermaid
flowchart LR
    F0["Faz 0: Tum Kurulumlar ve Altyapi"] --> F1["Faz 1: DB Log + Ayar Motoru + AI Tespit/OCR"]
    F1 --> F2["Faz 2: Temel Uctan Uca Ceviri MVP (Sayfa Ver -> Cevrilmis Gor)"]
    F2 --> F3["Faz 3: Sozluk + Stil Klonlama + Kuyruk + Depolama"]
    F2 --> F4["Faz 4: Mobil MVP (Direct Mode + 120fps Okuyucu)"]
    F3 --> F5["Faz 5: Evrensel Tarayici ve Sirali Toplu Indirici"]
    F4 --> F5
    F5 --> F6["Faz 6: Bagimsiz Yuzen Ekran Cevirici (Android/Win/iOS)"]
    F3 --> F7["Faz 7: Balon Editoru + CBZ/PDF/PSD + Ultra-Kalite"]
    F6 --> F8["Faz 8: Ucuz Bulut + SaaS Olcekleme + Magaza Yayini"]
    F7 --> F8
```

---

### 5.2 Detaylı Faz ve Alt-Faz Planları

> **Not:** Her alt faz kendi içinde **parça parça** kodlanır, **hemen birim testi** yazılır ve geçilir; her faz kapanışında **`DURUM_VE_DEVIR.md` güncellenir + `git commit` + `git push`** yapılır.

---

#### Faz 0 — Tüm Kurulumlar, Repo Bağlantısı, Çakışmasız Altyapı ve Canlı Model Doğrulamaları
*Hedef:* Tüm araçların eksiksiz kurulması, GitHub (`Muhammed-KRM/Wbtoon`) bağlantısının yapılması, çakışmasız Docker konteynerlerinin ayağa kaldırılması, `Python 3.12 + GTX 1650 CUDA/ONNX` görüntü modellerinin ve `Antigravity Proxy` LLM modellerinin **gerçekten çalıştığının test edilip doğrulanması**, ardından `baslat.bat` / `durdur.bat` ile ilk devrin kapatılması.

- **Alt Faz 0.1 — PowerShell İzinleri, Git Kimliği ve GitHub Repo Bağlantısı** *(Model: `Gemini 4 Hydrogen / Gemini 3.8 Flash`)*
  - Kurulum ve bağlantı komutları:
    ```powershell
    Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned -Force
    git init
    git branch -M main
    git config user.name "Muhammed-KRM"
    git config user.email "ustunmuhammed09@gmail.com"
    git remote add origin https://github.com/Muhammed-KRM/Wbtoon.git
    ```
  - `.gitignore`, `.editorconfig`, `.env.example` ve `README.md` oluşturulur.
  - **Doğrulama:** `git remote -v` (`Muhammed-KRM/Wbtoon.git`), `git config user.email` (`ustunmuhammed09@gmail.com`) ve `npm.cmd --version` hatasız döner.

- **Alt Faz 0.2 — Eksik SDK ve CLI Araçlarının Kurulumu ve Sürüm Doğrulaması** *(Model: `Gemini 4 Hydrogen / Gemini 3.8 Flash`)*
  - Mevcut makinede hazır olanlar: `git 2.55.0`, `dotnet 10.0.403`, `node v26.13.0`, `docker 29.8.1`, `uv`, `GTX 1650 (4096 MiB)`.
  - Kurulacak / doğrulanacak eksik araçlar (adım adım):
    ```powershell
    # 1. Python 3.12 (mevcut 3.14.7'ye dokunmadan uv ile izole kurulum)
    uv python install 3.12
    uv python list

    # 2. .NET 10 EF Core CLI
    dotnet tool install --global dotnet-ef --version 10.*
    dotnet ef --version

    # 3. Angular 22.3 CLI
    npm.cmd install -g @angular/cli@^22.3.0
    ng version

    # 4. Rust & Cargo (Tauri 2.13 masaustu ve WGC ekran cevirici icin)
    winget install --id Rustlang.Rustup -e --accept-source-agreements --accept-package-agreements
    cargo --version
    rustc --version

    # 5. Android Platform-Tools (adb) ve Flutter 3.50.1 (Mobil uygulama ve USB adb reverse icin)
    winget install --id Google.PlatformTools -e --accept-source-agreements --accept-package-agreements
    curl.exe -L -sS "https://storage.googleapis.com/flutter_infra_release/releases/stable/windows/flutter_windows_3.50.1-stable.zip" -o "$env:TEMP\flutter.zip"
    tar.exe -xf "$env:TEMP\flutter.zip" -C "$env:USERPROFILE"
    adb version
    flutter doctor -v
    ```
  - **Doğrulama:** Her aracın sürüm çıktısı alınır; eksik Visual Studio C++ Build Tools veya Android SDK lisansı varsa `flutter doctor --android-licenses` ile tamamlanır.

- **Alt Faz 0.3 — Çakışmasız Docker Compose Altyapısı (`docker-compose.dev.yml`)** *(Model: `Gemini 4 Neon`)*
  - `OtoEdit` (`5432/6379/5672/9000`), `VideoOzet` (`5433/6380/5673/9002`) ve `SesliKitap` (`5434/6381/5674/9010`) ile çakışmayan portlar (`5435`, `6382`, `5675/15675`, `9020/9021`) ile `docker-compose.dev.yml` ayağa kaldırılır:
    ```powershell
    docker compose -f docker-compose.dev.yml up -d --wait
    docker compose -f docker-compose.dev.yml ps
    ```
  - **Doğrulama:** 4 konteyner (`wbtoon-dev-postgres`, `wbtoon-dev-redis`, `wbtoon-dev-rabbitmq`, `wbtoon-dev-minio`) `healthy` durumuna geçer; yanında çalışan `otoedit-dev-*` veya `seslikitap-dev-*` konteynerlerinin etkilenmediği `docker ps` ile doğrulanır.

- **Alt Faz 0.4 — Python 3.12 CUDA / ONNX Görüntü Modelleri Canlı Doğrulama Testi** *(Model: `Gemini 4 Carbon / Argon`)*
  - AI Worker izole ortamı kurulur ve GPU/ONNX uyumu + model indirip çalıştırma testi yapılır:
    ```powershell
    cd src\ai-worker
    uv venv --python 3.12 .venv
    .\.venv\Scripts\python.exe -m pip install --upgrade pip
    uv pip install onnxruntime-gpu opencv-python-headless numpy pillow fastapi uvicorn pydantic pytest
    .\.venv\Scripts\python.exe ..\..\infra\scripts\verify-vision-models.py
    ```
  - `verify-vision-models.py` test içeriği:
    1. `onnxruntime.get_available_providers()` içinde `CUDAExecutionProvider` aktif olduğunu doğrular (`GTX 1650` CUDA sürücü eşleşmesi).
    2. Küçük bir test ONNX grafiği + örnek `PaddleOCR` / `comic-text-detector` / `LaMa` oturumunu yükleyip çıkarım alır ve serbest bırakır (sıralı bellek boşaltma testi).
    3. `nvidia-smi` ile peak VRAM kullanımının `≤ 3.5 GB` kaldığını raporlar.

- **Alt Faz 0.5 — Antigravity Proxy / LLM Canlı Model Doğrulama Testi** *(Model: `Gemini 4 Hydrogen / Gemini 3.8 Flash`)*
  - `.env` içindeki `ANTIGRAVITY_PROXY_URL=http://127.0.0.1:8045/v1` ve `ANTIGRAVITY_PROXY_KEY` kullanılarak `infra\scripts\verify-llm-models.ps1` çalıştırılır:
    1. `GET /v1/models` ile erişilebilir modelleri listeler.
    2. `gemini-3.8-flash-tiered`, `gemini-3.5-flash-lite`, `claude-sonnet-5-5-medium` ve seçili diğer modellerle örnek bir Korece/Japonca balon metnini Structured JSON formatında Türkçeye çevirir; HTTP durum kodu ve ms cinsinden yanıt süresini raporlar.

- **Alt Faz 0.6 — `.NET 10` İskeleti, `baslat.bat`, `durdur.bat`, `quality-gate.ps1` ve İlk Devir** *(Model: `Gemini 4 Neon`)*
  - `src/backend/Wbtoon.slnx` (.NET 10 Web API, Domain, Application, Infrastructure, Worker ve xUnit test projesi) oluşturulur.
  - Kök dizindeki `baslat.bat` (Docker + build + AI/API/Worker/UI başlatıcı) ve `durdur.bat` (yalnızca `Wbtoon-*` süreç ve konteynerlerini durduran güvenli betik) ile `infra/scripts/quality-gate.ps1`, `dev-usb-android.ps1`, `sync-pc.ps1` test edilir.
  - **Faz 0 Çıkış Kapısı:** `.\baslat.bat --no-pause` → `quality-gate.ps1` `0 Error` → `.\durdur.bat --no-pause` (diğer projeler açık kalarak) → `DURUM_VE_DEVIR.md` Devir `#001` → `git commit` → `git push -u origin main`.

---

#### Faz 1 — Çekirdek Altyapı: Derin DB Log Sistemi, Dinamik Model Motoru ve Tespit/OCR
*Hedef:* Henüz tam sayfayı boyamadan önce sistemin gözlemleme (`DiagnosticLog`), ayar (`6 Aşama + Özel Proxy`) ve görme (`SmartStitch + YOLO26/CTD + OCR`) çekirdeklerini testleriyle ayağa kaldırmak.

- **Alt Faz 1.1 — Veritabanı Şeması ve Derin Log Sistemi (`DiagnosticLogEngine`)** *(Model: `Gemini 4 Carbon / Argon`, Tek Dal)*
  - `Wbtoon.Domain/Entities/DiagnosticLogs.cs` + `AppDbContext.cs` + `LogDbContext.cs` + ilk EF Core migration'lar.
  - `BoundedDiagnosticTracer.cs` (maskeleme + `Channel<T>`) + `BackgroundLogFlushService.cs` (toplu yazım + JSONL deadletter).
  - Python tarafında `wbtoon_ai/core/tracer.py` (`@trace_step` dekoratörü).
  - **Unit Testler:** Maskeleme testi (`ApiKey` logda görünmez), `Channel` flush testi, DB kapalıyken JSONL deadletter testi.
- **Alt Faz 1.2 — 6-Aşamalı Kullanıcı Kontrollü Model & Proxy Ayar Motoru** *(Model: `Gemini 4 Neon`, Subagent Branch `feat/settings-llm`)*
  - `AiProviderSettingsService.cs` (`IDataProtectionProvider` şifreli anahtar + Redis cache), `ModelCatalogRegistry.cs` (Gemini `3.5+ / 3.8 Flash / 4 Hydrogen-Neon-Argon-Carbon`, Qwen, DeepSeek, GPT-6, TranslateGemma), `SettingsController.cs` (maskeli `GET`, canlı `/models`, `POST .../test`).
  - `UnifiedLlmClient.cs` (`IHttpClientFactory`, `<think>` temizliği, HTTP 400 uyum, `length` devam ettirme, `AllowFallbackToSecondaryProvider` kilidi).
  - **Unit Testler:** Anahtar maskeleme/şifreleme, `<think>` temizleme, Gemini/Antigravity proxy mock çağrı testleri.
- **Alt Faz 1.3 — `SmartStitch/SmartSplit`, `VramBudgetManager` (4 GB) ve `YOLO26/CTD + OCR`** *(Model: `Gemini 4 Carbon / Argon`, Subagent Branch `feat/ai-vision`)*
  - `vram_manager.py` (`LOW_VRAM_MODE=true` sıralı bellek yönetimi + `GPU_LOCK`), `stitcher.py`, `detector.py` (`YOLO26` + `comic-text-detector` ONNX), `ocr_router.py` (`PaddleOCR-VL v1.6` / `GLM-OCR` / `Manga-OCR`).
  - **Unit Testler:** Kesilmiş balonlu test görseli oluk bölme testi (`test_stitcher.py`), GTX 1650 `≤ 3.5 GB VRAM` testi, `ko/ja/en` örnek balon okuma testi.
- **Faz 1 Birleştirme & Çıkış Kapısı:** *(Model: `Gemini 4 Carbon / Argon` — Ayrı Merge Adımı)* `feat/settings-llm` ve `feat/ai-vision` dalları birleştirilir → tüm `xUnit` + `pytest` geçer → Devir `#002` + `git commit` + `git push`.

---

#### Faz 2 — Temel Uçtan Uca Çeviri MVP ("Sayfa Verdim → Okudu → Çevirdi → Temizledi → Türkçe Bastı → Ekranda Gösterdi!")
*Hedef:* Kullanıcı bir webtoon sayfası/bölümü yüklediğinde veya canlı çeviri istediğinde baştan sona Türkçe çevrilmiş görseli web/API ekranında anında görebilmelidir.

- **Alt Faz 2.1 — Hibrit Görsel Temizleme (`Inpainter`) ve Türkçe Tipografi (`Typesetter`)** *(Model: `Gemini 4 Carbon / Argon`, Subagent Branch `feat/inpaint-typeset`)*
  - `inpainter.py`: Düz-Balon renk varyansı algılayıp `< 2 ms` düz dolgu yapma + dokulu arka planda `LaMa ONNX` çalıştırma.
  - `typesetter.py`: Balon poligonu içi en büyük güvenli dikdörtgen, Türkçe karakter (`ğ, ü, ş, ı, İ, ö, ç`) destekli fontlar, ikili arama punto boyutlandırma, otomatik kontur ve katman JSON üretimi.
  - **Unit Testler:** `test_inpainter.py`, `test_typesetter.py` (taşma ve Türkçe karakter kontrolü).
- **Alt Faz 2.2 — `PythonAiWorkerClient`, `PageTranslationService` & `TranslateController`** *(Model: `Gemini 4 Carbon / Argon`, Subagent Branch `feat/backend-pipeline`)*
  - `server.py` (`/health`, `/v1/analyze`, `/v1/render`), `PythonAiWorkerClient.cs`, `SafeLocalStorageProvider.cs`, `PageTranslationService.cs`, `EfPageTranslationStore.cs`, `TranslateController.cs` (`POST /api/v1/translate/pages`, `GET /chapters`, `GET /chapters/{id}`, `GET /storage/{*key}`), `PipelineHub.cs` (SignalR `/hubs/pipeline`), `ImageHashCache` (`SHA-256` önbellek).
  - **Entegrasyon & Birim Testleri:** `SafeLocalStorageProviderTests`, `PageTranslationServiceTests`, `ServiceProviderResolutionTests` + gerçek *The Return of the Crazy Demon - Chapter 222* görseli üzerinde uçtan uca canlı çeviri, Türkçe görsel + katman JSON + DB `ExecutionTraces` & `FunctionStepLogs` doğrulaması.
- **Alt Faz 2.3 — Temel Web Okuyucu, Yükleyici ve Model Ayar Arayüzü (`Angular 22.3`)** *(Model: `Gemini 4 Neon`, Subagent Branch `feat/web-mvp`)*
  - `translate-studio.component.ts` (sürükle-bırak + canlı SignalR ilerleme), `webtoon-viewer.component.ts` (0px kesintisiz dikey okuyucu + Orijinal/Türkçe/Yan Yana + balon katman denetleyicisi), `library.component.ts`, `settings.component.ts` (6 aşamalı model seçici + Antigravity proxy bağlantı testi) ve `diagnostics.component.ts` (DB log & hata görüntüleme).
- **Faz 2 Birleştirme & Çıkış Kapısı:** *(Model: `Gemini 4 Carbon / Argon` — Ayrı Merge Adımı)* Tüm dallar birleştirilir → Canlı demo: webtoon sayfası yüklenir, site filigranı korunarak Türkçe çevrilir ve ekranda gösterilir → `quality-gate.ps1` PASS → Devir `#003` + `git commit` + `git push`.

---

#### Faz 3 — Akıllı Seri Kelime Havuzu, Birebir Yazı Stili/Font/Renk Klonlama, Toplu Kuyruk ve 3-Yönlü Depolama
*Hedef:* Okunan seriye göre tutarlı çeviri (kelime havuzu), orijinal paneldeki renk/kontur/kalınlık/italik/eğim/font/baloncuksuz stil özelliklerinin Türkçeye birebir klonlanması, çoklu bölüm kuyruğu, zombi kurtarma ve Yerel Klasör / Google Drive / Bulut seçimi.

- **Alt Faz 3.1 — Akıllı Seri Kelime Havuzu (`Glossary`) & `DeterministicGlossaryGuard`** *(Model: `Gemini 4 Carbon / Argon`, Subagent Branch `feat/glossary`)*
  - `GlossaryRetrievalService.cs` (`pgvector + pg_trgm` RRF hibrit arama), `GlossaryExtractConsumer.cs` (LLM'den yeni terim adayı çıkarma), `DeterministicGlossaryGuard.cs` (kilitli terim denetimi).
- **Alt Faz 3.2 — 3-Yönlü Stream Depolama (`Yerel Klasör`, `Google Drive`, `MinIO/R2`)** *(Model: `Gemini 4 Neon`, Subagent Branch `feat/storage`)*
  - `SafeLocalStorageProvider.cs`, `GoogleDriveStorageProvider.cs` (OAuth2 + klasör seçimi), `MinioR2StorageProvider.cs`.
- **Alt Faz 3.3 — Heartbeat, Zombi Kurtarma & Toplu İndirme/Çeviri Orkestratörü** *(Model: `Gemini 4 Carbon / Argon`, Subagent Branch `feat/queue-health`)*
  - `PipelineStateTracker.cs` (15s heartbeat + RabbitMQ kuyruk farkındalığı), `BatchDownloadOrchestrator.cs` (duraklat/devam et/yeniden dene).
- **Alt Faz 3.4 — Birebir Tipografi, Renk, Kontur, Kalınlık/Eğim Klonlama ve Baloncuksuz (`Free-Text / Sistem Penceresi / SFX`) Dizgi Motoru** *(Model: `Gemini 4 Carbon / Argon`, Subagent Branch `feat/style-cloning`)*
  1. **6'lı Konteyner & Baloncuksuz Metin Sınıflandırması (`style_analyzer.py` + `detector.py`):** Dairesellik (`4πA/P²`), köşe sayısı (`approxPolyDP`), HSV çerçeve doygunluğu ve tam genişlik kontur ROI araması ile `speech_bubble`, `scream_jagged`, `thought_whisper`, `narration_box`, `system_window` ve `free_text_or_sfx` ayrımı; koyu `system_window` arka planlarında (`bg_luma < 110`) yanlış satır bölünmesini engelleyerek çok satırlı sistem kutularının tek font ölçeğinde birleştirilmesi. Baloncuksuz (`free_text_or_sfx`) metinlerde dikdörtgen boyama yerine dış hatlı harf çekirdeği + komşu siyah kontur maskesinin (`text_stroke_mask`, `eff_dilate=5`) `LaMa ONNX` / `TELEA`'ya gönderilmesi (çizimin/arkaplanın korunması).
  2. **Piksel Tabanlı Renk, Degrade ve Kontur Çıkarımı:** Erozyonlu harf çekirdeğinde `LAB K-Means` ile gerçek yazı rengi (`fg_rgb` — kırmızı, mavi, altın, siyah, beyaz vb.) ve dikey renk geçişi (`gradient`); baloncuksuz dış hatlı SFX metinlerinde parlak iç dolgu (`gray >= 210`) + bitişik koyu halka (`gray <= 65`) üzerinden `distanceTransform` ile gerçek dış kontur rengi (`stroke_rgb`) ve piksel kalınlığı (`stroke_width_px = 3..6`) ölçümü. `system_window` kutularında ek bulanık arka ışıma olmadan (`has_glow=False`) net yüksek kontrastlı `#FFFFFF` metin korunumu.
  3. **Kalınlık (`Bold`), İtalik ve Dönüş Açısı (`rotation_deg`) Analizi:** Yarı-kontrast çekirdekte anti-aliasing arındırılmış `(p50 + p75) / cap_height` oranıyla `Light / Regular / Bold / Black` ağırlık tespiti (`Regular` konuşma balonlarının yanlışlıkla kalın çıkmasının engellenmesi); Sobel dikey eğim açısıyla `is_italic`; `cv2.minAreaRect` ile eğik/dinamik metin açısının (`-45°..+45°`) çıkarılması.
  4. **8 Arketipli Türkçe Çizgi Roman Font Eşleştirici (`font_matcher.py` + `wbtoon_ai/fonts/`):** Görsel stil vektörü + sıfır ek maliyetli LLM `style_hint` alanıyla `%100` Türkçe glif (`ğĞüÜşŞıİöÖçÇÂâ`) doğrulamalı 14 adet SIL OFL font ailesine (`BalsamiqSans`, `Nunito`, `Rubik`, `Kanit-Black`, `Anton-Regular`, `ChakraPetch`, `CrimsonPro`, `PatrickHand`, `Caveat`, `ShantellSans`, `Underdog`) eşleme; değişken ağırlıklı (`wght` axis) TTF dosyalarında `apply_font_variation` ile gerçek `Light/Regular/Bold/Black` eksen aktivasyonu ve kullanıcı özel font yükleme desteği.
  5. **Ölçek Duyarlı Dinamik Kutu & Zengin Katmanlı Render (`typesetter.py` + `style_renderer.py` + `TextLayerDto`):** Kapalı konuşma/bağırma balonlarında `bubble_mask_bbox` güvenli iç alanını kullanma, balonsuz SFX (`free_text_or_sfx`) bloklarında yatay/dikey panel alanına doğru akıllı genişleme ve tek-satır önceliği (`font_size_hint` rehberliğiyle orijinal punto ölçeğini koruma); 2x supersampled `RGBA` katman üzerinde renk/degrade, dış kontur, gölge, sistem penceresi dış ışıması (`outer_glow`) ve açılı döndürme (`BICUBIC`).
  6. **Birim & Görsel Doğrulama Testleri (`test_style_cloning.py`):** Kırmızı bağırma yazısı, siyah konturlu beyaz baloncuksuz çizim üstü SFX (`KILIÇ Çİ PATLAMASI!`), koyu mavi Manhwa `[SİSTEM]` penceresi satır birleştirme, değişken `wght` mürekkep yoğunluğu, tam genişlik balon sınıflandırması ve `20°` eğimli SFX üzerinde testler.
- **Faz 3 Birleştirme & Çıkış Kapısı:** *(Model: `Gemini 4 Carbon / Argon`)* `feat/glossary`, `feat/storage`, `feat/queue-health` ve `feat/style-cloning` dalları birleştirilir → xUnit & Testcontainers + `test_style_cloning.py` pytest + Angular Sözlük/Drive/Stil Önizleme bağlantısı + çok stilli webtoon panelinde canlı doğrulama → Devir `#004` + `git commit` + `git push`.

---

#### Faz 4 — Mobil Uygulama MVP (`Flutter 3.50`): Sunucusuz Bağımsız Telefon Modu (`Direct Mode`)
*Hedef:* Play Store'a çıkmadan önce kendi telefonuna APK kurarak **hiçbir sunucuya bağlı olmadan (`\$0/ay`)** okuma ve çeviri yapabilmek.

- **Alt Faz 4.1 — `ITranslationBackend`, `Drift` Yerel SQLite & SAF/Drive Depolama** *(Model: `Gemini 4 Neon`, Subagent Branch `feat/mobile-core`)*
  - `local_db.dart` (Seri, Bölüm, Sözlük, `LocalDiagnosticLogs`), `SafFolderWriter.kt` (Android klasör seçici), `google_drive_client.dart`, `network_security_config.xml` (Debug).
- **Alt Faz 4.2 — `DirectModeBackend` (ML Kit v2 + Mobil ONNX LaMa + Direkt LLM + Flutter Typesetter)** *(Model: `Gemini 4 Carbon / Argon`, Subagent Branch `feat/mobile-direct-ai`)*
  - `google_mlkit_text_recognition` (`ko/ja/en`), `OnnxMobileInpainter.kt` / `.swift` (`512×512 INT8 LaMa` + Düz-Balon dolgu), `direct_llm_client.dart` (Gemini/Proxy/OpenAI/DeepSeek + sözlük enjeksiyonu).
- **Alt Faz 4.3 — 120 fps Sıfır-OOM Dikey Okuyucu & Ayar Ekranı** *(Model: `Gemini 4 Neon`, Subagent Branch `feat/mobile-reader`)*
  - `ListView.builder` + `cacheExtent` dikey okuyucu, görsel/CBZ yükleme, telefon üzerinde çalışan model/proxy ayarları.
- **Faz 4 Birleştirme & Çıkış Kapısı:** *(Model: `Gemini 4 Carbon / Argon`)* `flutter test` + gerçek Android telefonda APK ile sunucusuz çeviri testi → Devir `#005` + `git commit` + `git push`.

---

#### Faz 5 — Evrensel Gömülü Tarayıcı ve Tek / Çoklu Bölüm / Çoklu Seri Sıralı İndirici
*Hedef:* Uygulamayı tarayıcı gibi kullanma (Google açılışı), eklentisiz canlı çeviri ve her sitede sırası bozulmayan indirme.

- **Alt Faz 5.1 — Ortak `universal-capture` TypeScript Motoru** *(Model: `Gemini 4 Carbon / Argon`, Subagent Branch `feat/universal-capture`)*
  - `dom-ranker.ts` (`rect.top + scrollY` mutlak sıralama), `network-hook.ts`, `scroll-stitcher.ts`, `chapter-link-detector.ts`, `element-picker.ts`, `safety-guard.ts` + tam `Vitest` testleri.
- **Alt Faz 5.2 — Mobil Uygulama İçi Tarayıcı (`WebView` / `WKWebView`) + Toplu İndirme Kuyruğu** *(Model: `Gemini 4 Carbon / Argon`, Subagent Branch `feat/mobile-browser`)*
  - `WebViewImageInterceptor.kt`, `WKWebViewBridge.swift`, Flutter tarayıcı ekranı (canlı viewport çeviri katmanı + seri/çoklu bölüm kuyruğu).
- **Alt Faz 5.3 — Bağımsız Masaüstü Uygulaması (`Tauri 2.13` + `Angular 22.3`) & Web Gömülü Tarayıcı Köprüsü** *(Model: `Gemini 4 Carbon / Argon`)*
  - `webview_interceptor.rs` (gömülü `WebView2`), `local_fs.rs` (PC klasör yazıcı), `.NET` SSRF korumalı `BrowserProxyService` & `BrowserController` (`/api/v1/browser/inspect|image|translate`, CAPTCHA/Cloudflare durdurma) ve Angular `BrowserWorkspaceComponent` (`01 // Web Sayfası`, `02 // Görsel Yakalayıcı + Çeviri`, `03 // Açık Sekmeyi Canlı Yansıt getDisplayMedia` — `Devir #013`).
- **Faz 5 Birleştirme & Çıkış Kapısı:** *(Model: `Gemini 4 Carbon / Argon`)* `Vitest` + Mobil WebView + Masaüstü Tauri testleri (karışık CDN sıralı test sayfasında %100 doğru sıra doğrulaması) → Devir `#006` + `git commit` + `git push`.

- **Alt Faz 5.5 — 60-30-10 Retro-Webtoon Koyu & Kağıt Modu, 2 Bölgeli Kare İkon Rayı & Doğrudan İşlem Yaptıran UX** *(Model: `Gemini 4 Argon / Carbon`)*
  1. **60-30-10 Webtoon Koyu Retro (`#161513` / `#1F1E1B` / `#252420` / `#E04328`) & Kağıt (`#EFECE4`) Tema Sistemi (`ThemeService` + `styles.css` + `src/mobile/lib/main.dart`):** Varsayılan Sıcak Sumi Koyu Mod (`data-theme="dark"`, `localStorage` kalıcılığı) ve üst barda tek tıkla `[ ☀ KAĞIT / ☾ KOYU ]` geçişi; `0px` keskin köşeler, koyu modda buton çerçeveleri ile sert ofset gölgelerin eşleşen `#F3EFE6` kırık beyaz retro mühür stili, `BorderRadius.zero` Flutter uyumu ve tüm alt bileşenlerde CSS tema değişkenleri.
  2. **2 Bölgeli Kare İkon Menüsü & RemixIcon Kalite Kapısı:** Üstte net 4 ana işlem (`BAŞLA`, `ÇEVİR`, `SİTEDEN`, `OKU` — ikon + mikro etiket + `0ms` `[data-tip]`), altta katlanır `[ ⚙ ARAÇ ]` (`SÖZLÜK` `ri-book-marked-line`, `KUYRUK` `ri-list-check-2`, `AYAR` `ri-equalizer-line`, `LOG` `ri-terminal-box-line`). `infra/scripts/quality-gate.ps1` içinde tüm Angular şablonlarındaki `ri-*` sınıflarını `remixicon.css` glifleriyle karşılaştıran otomatik denetim (`0` eksik ikon garantisi).
  3. **İlk Ekrandan Doğrudan İşlem Yaptıran Görev-Odaklı UX & Progressive Disclosure:** `/home` (`HomeHubComponent`) 3 büyük kare sekmeyle (`01 // ELİMDE SAYFA VAR`, `02 // SİTEDEN BÖLÜM ÇEK`, `03 // ÇEVRİLMİŞ BÖLÜM OKU`) kullanıcıyı başka sayfaya yönlendirmeden doğrudan ilk ekranda sayfa çevirip aynı ekranda okumasını sağlar; `/studio` ve `/browser` içindeki teknik/gelişmiş alanlar (`Seri Adı`, `Bölüm No`, `CSS Seçici`) varsayılan gizli `[ ⚙ Ek Seçenekler ]` altında toplanır, `[ ← GERİ ]` güvenli gezinme her adımda korunur (`Devir #008`).

---

#### Faz 6 — Bağımsız Yüzen Ekran Çevirici (`Bubble Translate` & `WGC` Overlay)
*Hedef:* Kullanıcının başka herhangi bir tarayıcı veya uygulamada gezerken tek butonla / otomatik modda anlık ekran çevirisi alabilmesi.

- **Alt Faz 6.1 — Android Yüzen Balon (`SYSTEM_ALERT_WINDOW` + `MediaProjection`)** *(Model: `Gemini 4 Carbon / Argon`)*
  - `AndroidManifest.xml`, `MediaProjectionCapture.kt` (Android 14+ uyumlu tek-kare yakalama + `computeLumaSignature` scroll-debounce), `BubbleOverlayService.kt` (sürüklenebilir `[ WB ]` tetikleyici + tıklamayı geçiren `TransparentOverlayView`), `MainActivity.kt` (`com.wbtoon.mobile/bubble` kanalı) ve Flutter `BubbleControlScreen` + `bubble_overlay_test.dart`.
- **Alt Faz 6.2 — Windows Bağımsız Ekran Çevirici (`Rust WGC/Win32` + Tıklama-Geçiren Overlay) + `.NET /live` + Angular Paneli** *(Model: `Gemini 4 Carbon / Argon`)*
  - `POST /api/v1/translate/live` (`TranslateController.cs` + `PageTranslationService.TranslateLiveScreenAsync`), `wgc_capture.rs` (`PerMonitorV2` DPI + GDI/BitBlt yakalama + `ScrollDebounceTracker`), `transparent_overlay.rs` (`WS_EX_LAYERED | WS_EX_TRANSPARENT` + taşma kırpma) ve Angular `ScreenTranslatorComponent` (`/screen-translate`, `EKRAN` aracı).
- **Alt Faz 6.3 — iOS Karşılıkları (`Safari Web Extension` + `Share Extension`) & `ServerModeBackend` Geçiş Testi** *(Model: `Gemini 4 Neon`)*
  - `src/mobile/ios/SafariExtension/` (`manifest.json`, `content.js`, `background.js`, `SafariWebExtensionHandler.swift`), `src/mobile/ios/ShareExtension/ShareViewController.swift` ve `server_mode_backend_test.dart` (`DirectMode` ↔ `ServerMode` canlı geçiş testi).
- **Faz 6 Birleştirme & Çıkış Kapısı:** `quality-gate.ps1` **95/95 PASS (0 Uyarı / 0 Hata)** → Devir `#010` + `git commit` + `git push`.

---

#### Faz 7 — Tahribatsız Katman Editörü, Çoklu Dışa Aktarma ve Ultra-Kalite Modu
*Hedef:* Profesyonel tarama/düzenleme kalitesi ve yan özelliklerin tamamlanması.

- **Alt Faz 7.1 — Tahribatsız Balon/Maske Editörü & `CBZ / PDF / PSD` Dışa Aktarma** *(Model: `Gemini 4 Neon`)*
  - `IChapterEditorExportService` / `ChapterEditorExportService.cs` + `ChapterEditorController.cs` (`PUT /api/v1/chapters/{id}/pages/{pageIndex}/layers` ile orijinal `RawStorageKey` korunarak yeniden render; `GET .../export?format=cbz|pdf|psd` saf `.NET` `ExportBuilders.cs` ile `ComicInfo.xml` CBZ, `%PDF-1.4` PDF ve 2 katmanlı `8BPS` `.psd` üretimi).
  - Angular `WebtoonViewerComponent` katman editörü + `[ Yeniden Render Et ]` ve `LibraryComponent` `[ CBZ | PDF | PSD ]` dışa aktarma butonları (`Phase7EditorExportAndBatchTests`).
- **Alt Faz 7.2 — `FLUX.1-Fill` Ultra-Inpainting Adaptörü & `%50 İndirimli Batch API` Modu** *(Model: `Gemini 4 Carbon / Argon`)*
  - Python `FluxFillInpaintAdapter` (`flux_inpainter.py` + `inpainter.py` + `orchestrator.py` + `test_flux_adapter.py`) ile uzak FLUX uç noktasına gönderim ve 4 GB GPU güvenliği için otomatik LaMa/TELEA geri dönüşü; `.NET` `IBatchLlmService` / `BatchLlmService.cs` & `POST /api/v1/jobs/batch` ile `%50` indirimli JSONL Batch kuyruğu.
- **Faz 7 Birleştirme & Çıkış Kapısı:** `quality-gate.ps1` **100/100 PASS (0 Uyarı / 0 Hata)** → Devir `#011` + `git commit` + `git push`.

---

#### Faz 8 — Ucuz Bulut Dağıtımı, Çok Kullanıcılı Ölçekleme ve App Store / Play Store Yayını
*Hedef:* Geliştirme ve kişisel kullanımdan küresel mağaza yayınına güvenli geçiş.

- **Alt Faz 8.1 — Ucuz Bulut & Serverless GPU Dağıtımı (`infra/deploy/`)** *(Model: `Gemini 4 Carbon / Argon`)*
  - `Dockerfile.api` (`.NET 10` multi-stage non-root), `Dockerfile.ai-worker-cuda` (`CUDA 12.4 + Python 3.12`), `modal_serverless_worker.py` (boşta `$0` GPU), `docker-compose.prod.yml`, `Caddyfile` ve `.env.prod.example`.
- **Alt Faz 8.2 — Çok Kullanıcılı Kota/Kredi Defteri & Eşzamanlı Önbellek Yük Testi** *(Model: `Gemini 4 Hydrogen / Carbon`)*
  - `ICreditLedgerService` / `CreditLedgerService.cs` (`ImageHashCache` isabetinde `0` kredi, Batch modunda `%50` indirim, `SemaphoreSlim` atomik bakiye koruması), `AccountController.cs` (`GET /api/v1/account/quota`) ve `QuotaAndConcurrencyLoadTests.cs` (**25 eşzamanlı kullanıcı** yük/önbellek verim testi).
- **Alt Faz 8.3 — Google Play & Apple App Store Politika/Gizlilik Paketleri ve Otomatik Güvenlik Denetimi** *(Model: `Gemini 4 Carbon / Argon`)*
  - `docs/store-compliance/PRIVACY_POLICY_TR_EN.md`, `docs/store-compliance/STORE_SUBMISSION_CHECKLIST.md` ve `infra/scripts/verify-store-compliance.ps1` (`quality-gate.ps1` `[7/7]`: `0` gömülü korsan kaynak / `0` sızmış anahtar / Release Manifest cleartext kilidi).
- **Faz 8 Kapanış:** `quality-gate.ps1` **7/7 aşama, 102/102 Test PASS (0 Uyarı / 0 Hata)** → Devir `#012` + `git commit` + `git push` (canlı bulut deploy, Play `.jks` imzalama ve macOS Xcode `.ipa` adımları harici hesap/donanım sınırı olarak `DURUM_VE_DEVIR.md`'ye devredildi).

---

### 5.3 Ek: Projemizin Resmi `DURUM_VE_DEVIR.md` Başlangıç Şablonu

Faz 0 tamamlandığında repo kökünde oluşturulacak `DURUM_VE_DEVIR.md` dosyası `Stratocraft` standardına göre şu iskeleti kullanacaktır:

```markdown
# 📌 Wbtoon — Canlı Proje Durumu ve Bilgisayarlar Arası Yapay Zeka Devir Raporu (`DURUM_VE_DEVIR.md`)

> [!IMPORTANT]
> **YAPAY ZEKA AJANI İÇİN ZORUNLU BAŞLANGIÇ TALİMATI:**
> 1. Yeni sohbete/oturuma başlar başlamaz `git status -s` ve `git log -5 --oneline --date=iso` çalıştırıp reponun bu dokümanla birebir eşleştiğini doğrula.
> 2. Ana mimari anayasası olan `docs/DOK4_ADIM_ADIM_GELISTIRME_PLANI.md` kurallarına (parça parça kodlama, zorunlu unit test, DB log, subagent branch/model/merge disiplini) uy.
> 3. Hiçbir dosyada makineye özel mutlak yol (`D:\...`) kullanma; göreceli yol kullan.

## 1. Aktif Devir Kimliği
| Alan | Değer |
| :--- | :--- |
| **Devir Numarası** | `#001` (Faz X.Y — Kısa Özet) |
| **Son Güncelleme (ISO-8601)** | `2026-12-XXTXX:XX:XX+03:00` |
| **Aktif Test / Kalite Kapısı** | `.NET xUnit: X/X PASS` \| `Python pytest: X/X PASS` \| `Vitest: X/X PASS` \| `Angular/Flutter: X/X PASS` |
| **Peak VRAM / Performans** | `X.XX GB / 4.00 GB (GTX 1650)` \| `Canlı Çeviri: X.X sn` |
| **Aktif Branch / Commit** | `main` @ `<short-sha>` |

## 2. Tamamlanan İşler Geçmişi (Devir #001 ..)
- ✅ **Devir #001:** Değiştirilen dosyalar, çözülen sorunlar, eklenen testler ve DB log kapsama durumu.

## 3. Bilinen Açık Sorunlar & Yarım Kalan Noktalar
- 🧪 Kullanıcı tarafından gerçek cihazda/tarayıcıda test edilecek maddeler.

## 4. Aktif Sistem Konfigürasyonu & Port Haritası
- Angular UI (`4400`), .NET 10 Backend API (`5301`), Python 3.12 AI Worker (`5305`), Postgres (`5435`), Redis (`6382`), RabbitMQ (`5675` / UI `15675`), MinIO (`9020` / UI `9021`), Antigravity Proxy (`8045`), Android USB (`adb reverse tcp:5301 tcp:5301`).

## 5. Sıradaki İlk İş (Diğer Bilgisayar İçin Başlangıç Adımı)
1. `.\infra\scripts\sync-pc.ps1 -Pull` çalıştır ve `git log -5 --oneline` teyit et.
2. Sıradaki alt fazı (`Faz X.Y`) `docs/DOK4_ADIM_ADIM_GELISTIRME_PLANI.md` planına göre başlat.
```
