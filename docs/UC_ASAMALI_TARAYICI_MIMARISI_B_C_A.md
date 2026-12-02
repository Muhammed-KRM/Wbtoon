# Wbtoon — 3 Aşamalı Gerçek Tarayıcı ve Site Açma Mimarisi (`1. B → 2. C → 3. A`)

> [!IMPORTANT]
> **KESİN UYGULAMA VE DURMA KURALI (`STOP-GATE` DİSİPLİNİ):**
> 1. Bu doküman **3 sıralı geliştirme aşamasından** oluşur: **1. Aşama (Yöntem B) → 2. Aşama (Yöntem C) → 3. Aşama (Yöntem A)**.
> 2. Her aşama tamamlandığında birim/entegrasyon testleri (`infra/scripts/quality-gate.ps1`) ve canlı doğrulama çalıştırılır, `DURUM_VE_DEVIR.md` güncellenir, Git commit/push yapılır ve **geliştirme tamamen durdurulur**.
> 3. **Kullanıcı o aşamayı kendi cihazında bizzat test edip onay vermeden bir sonraki aşamaya KESİNLİKLE geçilmez.**
> 4. Hiçbir aşamada CAPTCHA, reCAPTCHA, hCaptcha, Cloudflare Turnstile veya anti-bot doğrulamalarını otomatik atlatan/sahtecilik yapan (`stealth`, `FlareSolverr`, sahte parmak izi vb.) kod yazılmaz; doğrulama kapısı çıktığında otomasyon derhal durur ve kontrol gerçek kullanıcıya bırakılır.

---

## Bölüm 1 — Hedef, Çalışma Kuralı ve "Bot Koruması vs. Gerçek Kullanıcı Tarayıcısı" Netleştirmesi

### 1.1. Biz Bot Kullanmıyoruz — Amacımız Ne?
Wbtoon kullanıcısının amacı dış sitelere otomatik bot saldırısı veya CAPTCHA bypass yapmak değil; **okuduğu webtoon/manga sitesini (`asurascans.com`, Webtoon, MangaDex vb.) tıpkı normal bir insan gibi görsel bir tarayıcı penceresinde açabilmek, sayfayı gezip bölüm görsellerini temiz şekilde Türkçeye çevirmektir.**

### 1.2. Mevcut `/browser` Neden Açmadı? (Sorun Bot Olmamız Değil)
`http://127.0.0.1:4400/browser` (`SİTEDEN`) ekranında `asurascans.com/browse/comics` adresinin beyaz/boş kalmasının nedeni bot engeli değil, mevcut statik HTML proxy mimarisinin teknik sınırlarıdır:
1. **DuckDuckGo Yönlendirme Sarıcısı (`uddg=`):** DuckDuckGo Lite sonucuna tıklandığında `https://duckduckgo.com/l/?uddg=https%3A%2F%2Fasurascans.com%2F...` adresi döndü. Bu ara sayfa yönlendirmeyi HTTP `302` ile değil JavaScript ile yaptığı ve sunucumuz güvenlik gereği `<script>` bloklarını sildiği için istek hedef siteye ulaşmadan beyaz ekranda kaldı.
2. **Modern SPA (`Next.js` / `React`) Hidrasyon Eksikliği:** Asura Scans gibi modern siteler içeriği HTML içinde hazır göndermek yerine tarayıcıdaki JavaScript motoruyla oluşturur. Statik `<iframe sandbox="allow-scripts" [srcdoc]="...">` içinde hem `<script>` silindiği hem de **Same-Origin / CORS** ve **`X-Frame-Options: DENY / SAMEORIGIN`** kuralları devreye girdiği için modern siteler `<iframe>` içinde render edilemez.

### 1.3. Üç Aşamalı Yöntemin Gerçek Kullanıcı Deneyimi Açısından Karşılaştırması

```mermaid
flowchart LR
    U[Gerçek Kullanıcı] -->|"Aşama 1: Yöntem B"| B["/browser Web Arayüzü<br/>Edge/Chrome CDP Canlı Tuval"]
    U -->|"Aşama 2: Yöntem C"| C["Tauri v2 & Flutter<br/>Native WebView2 / WebView"]
    U -->|"Aşama 3: Yöntem A"| A["Normal Chrome Sekmesi<br/>Manifest V3 Eklentisi"]

    B -->|"SSRF + CheckSafetyGate"| API["Wbtoon .NET 10 API (:5301)"]
    C -->|"universal-capture.iife.js"| API
    A -->|"Doğrudan Sekmeden"| API
    API --> AI["Python AI Worker (:5305)"]
```

| Aşama | Yöntem | Ne Problemi Çözer? | "Siteyi Gerçek Kullanıcı Gibi Açma" Uygunluğu | Dürüst Teknik Sınır & Davranış |
| :--- | :--- | :--- | :--- | :--- |
| **1. Aşama** | **Yöntem B:** `/browser` İçi Gerçek Tarayıcı Akışı (CDP Screencast) + `uddg=` Düzeltmesi | DuckDuckGo `uddg=`, `X-Frame-Options`, `CORS` ve `Next.js/React` SPA sorunlarını `http://127.0.0.1:4400/browser` web sekmesinin **tam içinde** çözer. | **Yüksek — Web uygulaması içinden çıkmadan** gerçek Chromium/Edge motoruyla sayfayı görüp tıklamanı ve kaydırmanı sağlar. | Arka planda Chrome/Edge CDP (uzaktan hata ayıklama kanalı) ile çalıştığı için çok agresif Cloudflare Turnstile kapıları oturumu inceleme bayrağıyla durdurabilir; doğrulama otomatik aşılmaz, çıktığında otomasyon durur. |
| **2. Aşama** | **Yöntem C:** Masaüstü (`Tauri v2 Native WebView2`) + Mobil (`Flutter Native WebView`) | İşletim sisteminin kendi gerçek `WebView2` / Android `WebView` / iOS `WKWebView` motorunu `WebDriver` olmadan doğrudan uygulama penceresine gömer. | **Çok Yüksek — Native yerleşik tarayıcıdır.** Kalıcı çerez profili tutar; insan doğrulaması sorulursa kullanıcı uygulama içindeki gerçek tarayıcıda kendisi geçebilir. | Yalnızca Tauri masaüstü `.exe` ve Flutter mobil uygulaması içinde çalışır; Chrome'daki `http://127.0.0.1:4400` web sekmesine OS native child pencere gömülemez. |
| **3. Aşama** | **Yöntem A:** Wbtoon Chrome/Edge Tarayıcı Eklentisi (`Manifest V3` — `src/browser-extension`) | Kullanıcının her gün kullandığı **normal Chrome sekmesini** doğrudan Wbtoon çeviri stüdyosuna dönüştürür. | **%100 Doğal İnsan Oturumu.** Hiçbir proxy, `iframe` veya CDP otomasyon bayrağı yoktur; sitede ne açıksa anında yakalayıp sayfada yerinde Türkçeye çevirir. | Kullanıcının tarayıcıya tek seferlik eklenti yüklemesini (`chrome://extensions` paketlenmemiş veya mağaza) gerektirir. |

---

## Bölüm 2 — Mevcut Kod Akışı ve Tespit Edilen Kök Nedenler (Referans Envanteri)

Mevcut kod tabanında üç aşamanın üzerine kurulacağı dosya ve satır referansları şunlardır:

1. **`BrowserProxyService.cs`** ([BrowserProxyService.cs](file:///d:/wbtoon/src/backend/Wbtoon.Infrastructure/Services/BrowserProxyService.cs))
   - **Statik HTML çekimi (Satır `51-57`):** `InspectPageAsync` şu an `HttpClient.GetAsync` ile düz HTML metni çeker; JavaScript çalıştıran bir DOM motoru içermez.
   - **SSRF koruması (Satır `182-220`):** `EnsureSafePublicUriAsync` ve `IsPrivateOrReservedIp` yerel ağ (`127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, link-local, loopback) ve geçersiz şemaları engeller. **Tüm 3 aşamada da korunacaktır.**
   - **Arama yönlendirmesi (Satır `227-234`):** `NormalizeUrlOrSearch` sorguları `https://lite.duckduckgo.com/lite/?q=...` adresine çevirir; dönen linklerdeki `/l/?uddg=...` sarmalayıcısını henüz açmaz.
   - **Script temizleme (Satır `289-300`, `358`):** `SanitizeHtmlForSandbox` ve `ScriptBlockRegex` XSS'i önlemek için sayfanın `<script>` kodlarını kaldırır; bu yüzden SPA sayfalar ve JS tabanlı yönlendirmeler çalışmaz.
2. **Angular `/browser` Bileşeni** ([browser-workspace.component.ts](file:///d:/wbtoon/src/web-desktop/src/app/features/browser-workspace/browser-workspace.component.ts))
   - **Sekme 01 Görünümü (Satır `125-149`):** `<iframe class="wb-browser-iframe" sandbox="allow-scripts" [srcdoc]="safeSrcDoc()">` kullanır ve alt sayfadan `wbtoon-nav` `postMessage` olaylarını dinler (Satır `256-261`).
   - **Sekme 02 ve 03 (Satır `151-207`):** Proxy şerit yakalayıcı ve `getDisplayMedia` sekme yansıtma mevcuttur.
3. **Ortak DOM & Güvenlik Çekirdeği (`@wbtoon/universal-capture`)** ([index.ts](file:///d:/wbtoon/src/packages/universal-capture/src/index.ts))
   - Satır `1-47`: `checkSafetyGate`, `rankVisibleStrips`, `detectChapterLinks`, `runControlledScrollCapture`, `attachElementPicker` (`esbuild` çıktısı: `dist/universal-capture.iife.js`). **Her 3 aşamada da ortak yakalama ve güvenlik kapısı beyni olarak kullanılacaktır.**
4. **Mevcut Tauri 2 Masaüstü Altyapısı**
   - [Cargo.toml](file:///d:/wbtoon/src/web-desktop/src-tauri/Cargo.toml) (Satır `1-23`): `desktop-gui = ["dep:tauri"]` özelliği tanımlı, `tauri = { version = "2", optional = true }` bağlı.
   - [main.rs](file:///d:/wbtoon/src/web-desktop/src-tauri/src/main.rs) (Satır `1-13`): Temel `tauri::Builder::default()` iskeleti var; henüz child webview ve `.invoke_handler(...)` komutları bağlı değil.
   - [webview_interceptor.rs](file:///d:/wbtoon/src/web-desktop/src-tauri/src/webview_interceptor.rs) (Satır `1-92`): `universal-capture.iife.js` JSON çıktısını doğrulayıp `safety.blocked` kontrolü yapan ve `doc_top`/`doc_left` sıralayan Rust modülü hazır.
5. **Mevcut Mobil & API Altyapısı**
   - [pubspec.yaml](file:///d:/wbtoon/src/mobile/pubspec.yaml) (Satır `1-48`) ve [mobile_browser_screen.dart](file:///d:/wbtoon/src/mobile/lib/features/browser/mobile_browser_screen.dart) (Satır `1-150`): `com.wbtoon.mobile/browser` `MethodChannel` köprüsü kurulu ancak ekranda henüz gömülü `PlatformView` (`AndroidView` / `UiKitView`) yok.
   - [Program.cs](file:///d:/wbtoon/src/backend/Wbtoon.Api/Program.cs) (Satır `20-37`): CORS şimdilik yalnızca `http://localhost:4400` ve `http://127.0.0.1:4400` için açık; SignalR `/hubs/pipeline` haritası aktif.

---

## Bölüm 3 — Açık Kaynak ve Endüstri Mimari Referansları

Üç aşamanın her biri sektördeki kendini kanıtlamış açık kaynak mimarilerden uyarlanmıştır:

1. **Yöntem B Referansı (Web Uygulaması İçi Uzaktan Tarayıcı Akışı — RBI):**
   - `m1k1o/neko`, `BrowserBox/BrowserBox` ve Chromium **Chrome DevTools Protocol (CDP)** `Page.startScreencast` + `Input.dispatchMouseEvent` mimarisi.
   - Ekstra ağır Docker imajı veya harici Playwright bağımlılığı zorunluluğu olmadan, .NET 10'un yerleşik `System.Net.WebSockets.ClientWebSocket` ve sistemdeki Chrome/Edge (`msedge.exe` / `chrome.exe`) ikili dosyası üzerinden kare akışı + fare/klavye iletimi.
2. **Yöntem C Referansı (Native Multi-WebView — Masaüstü & Mobil):**
   - **Tauri v2 Native Child Webviews:** `tauri` crate'inin `unstable` bayrağı altındaki `WebviewBuilder::new(..., WebviewUrl::External(...))` ve `window.add_child(...)` API'si (`WebView2` üzerinde tam doğal pencere katmanı, sıfır `X-Frame-Options` engeli).
   - **Mihon (`mihonapp/mihon`) & Haruneko:** Android'de sistem `android.webkit.WebView` ile gerçek tarayıcı oturumu + JavaScript enjeksiyon köprüsü.
3. **Yöntem A Referansı (Manifest V3 Tarayıcı Eklentisi + Yerel AI Köprüsü):**
   - `zyddnys/manga-image-translator` + `hcharbonnier/manga-image-translator-chrome-extension`, `lehuyqq/Manga-Translator-Extension`, `dinotong/Manga-Translator`, *Torii* ve *Ichigo* eklentileri.
   - `MutationObserver` / `IntersectionObserver` ile aktif sekmedeki uzun şerit (`<img>` / `<canvas>`) panellerini tespit edip yerel API (`http://127.0.0.1:5301`) üzerinden çevirerek DOM üzerine birebir yerleştirme.

---

## Bölüm 4 — Aşama Aşama Teknik Geliştirme Planı (`B → C → A`)

```mermaid
flowchart TD
    S1["AŞAMA 1: Yöntem B<br/>DuckDuckGo uddg= Fix + .NET CDP Tarayıcı Akışı + Angular Canvas"] --> G1{{"🛑 DURMA NOKTASI #1<br/>Quality Gate + Push + Kullanıcı Testi"}}
    G1 -->|"Kullanıcı Onayı"| S2["AŞAMA 2: Yöntem C<br/>Tauri v2 Child WebView2 + Flutter Native WebView"]
    S2 --> G2{{"🛑 DURMA NOKTASI #2<br/>Quality Gate + Push + Kullanıcı Testi"}}
    G2 -->|"Kullanıcı Onayı"| S3["AŞAMA 3: Yöntem A<br/>Manifest V3 Chrome/Edge Eklentisi (src/browser-extension)"]
    S3 --> G3{{"🛑 DURMA NOKTASI #3<br/>Final Quality Gate + Push + Kullanıcı Testi"}}
```

---

### AŞAMA 1 (YÖNTEM B): `/browser` İçinde Gerçek Etkileşimli Tarayıcı Motoru (CDP Screencast) + Yönlendirme Düzeltmesi — ✅ TAMAMLANDI (`Devir #014`, Kullanıcı Testi Bekleniyor — Stop Gate #1)

**Hedef:** Chrome içindeki `http://127.0.0.1:4400/browser` sekmesini terk etmeden; `asurascans.com/browse/comics` gibi `Next.js/React` ve `X-Frame-Options` kullanan siteleri canlı çalışan gerçek Chromium/Edge motoru üzerinden `<canvas>` alanında görüntülemek, tıklamak, kaydırmak ve yakalanan görselleri tek tıkla Türkçeye çevirmek; ayrıca DuckDuckGo `uddg=` yönlendirme hatasını kökünden çözmek.

#### Alt Adım 1.1 — DuckDuckGo `uddg=` ve HTML Meta Yönlendirme Düzeltmesi
- **Değişecek Dosya:** `src/backend/Wbtoon.Infrastructure/Services/BrowserProxyService.cs`
  - `UnwrapRedirectWrapper(Uri uri)` yardımcı metodu eklenecek:
    - `duckduckgo.com/l/` adreslerindeki `uddg` sorgu parametresini çözüp geçerli HTTP/HTTPS hedef URL'ye çevirecek (ör. `https://asurascans.com/browse/comics`).
    - İlk HTTP yanıtı sonrasında gerekirse `<meta http-equiv="refresh" content="0;url=...">` ve tek adımlık JS `location.replace(...)` yönlendirmelerini en fazla `3` sıçramaya (`maxRedirects = 3`) kadar, her sıçramada `EnsureSafePublicUriAsync` SSRF kontrolünden geçirerek takip edecek.
- **Test:** `src/backend/tests/Wbtoon.UnitTests/BrowserProxyServiceTests.cs` içine DuckDuckGo `/l/?uddg=...` çözümleme ve loopback SSRF engelleme testi eklenecek.

#### Alt Adım 1.2 — .NET 10 CDP Canlı Tarayıcı Oturum Servisi
- **Yeni Arayüz:** `src/backend/Wbtoon.Application/Interfaces/IBrowserSessionService.cs`
  - Önerilen DTO ve imzalar:
    - `record BrowserSessionStateDto(string SessionId, string CurrentUrl, string Title, int ViewportWidth, int ViewportHeight, bool SafetyBlocked, string? SafetyReason, bool LiveEngineAvailable)`
    - `record BrowserInputEventDto(string Type, double X, double Y, double DeltaY, string? Key, string? Text)` (`mouseMove`, `mouseDown`, `mouseUp`, `wheel`, `keyDown`, `char`)
    - `Task<BrowserSessionStateDto> OpenOrNavigateAsync(Guid userId, string urlOrQuery, int width, int height, CancellationToken ct)`
    - `Task SendInputAsync(string sessionId, BrowserInputEventDto input, CancellationToken ct)`
    - `Task<BrowserInspectResponseDto> CaptureDomAndRankAsync(Guid userId, string sessionId, CancellationToken ct)`
    - `Task CloseSessionAsync(string sessionId)`
- **Yeni Servis:** `src/backend/Wbtoon.Infrastructure/Services/CdpBrowserSessionService.cs`
  - **Tarayıcı Keşfi (Sıfır Ağır İndirme):** Windows'ta kurulu Edge (`msedge.exe`) veya Chrome (`chrome.exe`) ikilisini (`Program Files`, `Program Files (x86)`, `LocalAppData`) bulur; bulunamazsa zarifçe `LiveEngineAvailable = false` dönerek mevcut proxy moduna düşer.
  - **Saf .NET CDP Köprüsü:** Seçilen tarayıcıyı rastgele boş bir yerel port (`--remote-debugging-port=0`) ve kullanıcıya ait kalıcı/yalıtılmış `--user-data-dir` ile başlatır; `System.Net.WebSockets.ClientWebSocket` ile bağlanır.
  - **Kullanılacak CDP Komutları:** `Page.enable`, `Page.navigate`, `Page.startScreencast` (`format: "jpeg"`, `quality: 75`), `Page.screencastFrameAck`, `Input.dispatchMouseEvent`, `Input.dispatchKeyEvent`, `Runtime.evaluate`.
  - **SSRF & Güvenlik Kapısı Zorunluluğu:**
    - `Page.navigate` öncesi her URL `EnsureSafePublicUriAsync` kontrolünden geçer.
    - Her sayfa yüklemesi ve yakalama öncesinde `src/packages/universal-capture/dist/universal-capture.iife.js` enjekte edilip `window.WbtoonCapture.checkSafetyGate()` çalıştırılır; Cloudflare Turnstile / CAPTCHA / anti-bot tespit edilirse `SafetyBlocked = true` işaretlenip otomasyon/yakalama durdurulur.
  - **Kayıt:** `src/backend/Wbtoon.Infrastructure/DependencyInjection.cs` içine `Singleton` `IBrowserSessionService` kaydı eklenir; `IAsyncDisposable` ile uygulama kapanışında başlatılan alt süreçler temizlenir.

#### Alt Adım 1.3 — SignalR Akışı & REST Kontrol Uç Noktaları
- **Yeni Hub:** `src/backend/Wbtoon.Api/Hubs/BrowserSessionHub.cs` (`/hubs/browser-session`)
  - Kare akışını (`ScreencastFrame` -> `sessionId`, `base64Jpeg`, `currentUrl`, `title`, `safetyBlocked`) istemciye iletir ve fare/klavye olaylarını (`SendInput`) düşük gecikmeyle arka uca taşır.
- **Güncellenecek Dosyalar:**
  - `src/backend/Wbtoon.Api/Program.cs`: `app.MapHub<BrowserSessionHub>("/hubs/browser-session");`
  - `src/backend/Wbtoon.Api/Controllers/BrowserController.cs`:
    - `POST /api/v1/browser/session` (oturumu aç / yönlendir)
    - `POST /api/v1/browser/session/{sessionId}/capture` (`universal-capture` DOM ranker ile sayfadaki gerçek Y-sıralı çizgi roman şeritlerini ve bölüm linklerini çek)
    - `DELETE /api/v1/browser/session/{sessionId}` (oturumu kapat)

#### Alt Adım 1.4 — Angular `/browser` Etkileşimli Tuval (`<canvas>`) Arayüzü
- **Değişecek Dosyalar:**
  - `src/web-desktop/src/app/core/models/wbtoon.models.ts` & `src/web-desktop/src/app/core/services/api-client.service.ts`
  - `src/web-desktop/src/app/features/browser-workspace/browser-workspace.component.ts`
  - `src/web-desktop/src/styles.css`
- **Arayüz Davranışı:**
  - `01 // WEB SAYFASI GÖRÜNÜMÜ` içinde `CANLI TARAYICI (CDP)` ve `HAFİF ÖNİZLEME (HTML)` seçeneği:
    - Canlı motorda `<canvas>` üzerinde gerçek Chromium görüntüsü akar (`0px` keskin Retro çerçeve).
    - Fare tıklaması, tekerlek kaydırma ve klavye tuşları SignalR `SendInput` üzerinden gerçek tarayıcıya aktarılır; adres çubuğu gerçek sayfa URL'si ile senkron kalır.
    - Üst/yan **`[ Bu Sayfadan Şeritleri Yakala & Çevir ]`** butonu `POST .../capture` ile `Next.js/React` içinden yüklenen yüksek çözünürlüklü görselleri Y sırasına göre `02 // GÖRSEL YAKALAYICI` sekmesine aktarır.
    - Güvenlik kapısı algılandığında yakalama kırmızı uyarı bandıyla durur.

#### Alt Adım 1.5 — Aşama 1 Doğrulama, Devir ve Durma
- **Testler:** `CdpBrowserSessionService` birim testleri (CDP komut serileştirme, SSRF engelleme, `checkSafetyGate` durdurma, DuckDuckGo `uddg=` çözümleme), Angular `ng build` (`0` uyarı) + Vitest, `infra/scripts/quality-gate.ps1` tam geçer.
- **Canlı Kontrol:** `http://127.0.0.1:4400/browser` üzerinden `https://asurascans.com/browse/comics` veya DuckDuckGo araması yönlendirmesi doğrulanır.
- **Devir & Git:** `DURUM_VE_DEVIR.md` güncellenir, commit & push yapılır.
- **🛑 DURMA NOKTASI #1:** Burada durulur ve senden **"Aşama 1'i test ettim, Aşama 2'ye (Yöntem C) geç"** onayı beklenir.

---

### AŞAMA 2 (YÖNTEM C): Masaüstü (`Tauri v2 Native WebView2`) & Mobil (`Flutter Native WebView`) Gömülü Tarayıcı — ✅ TAMAMLANDI (`Devir #015`, Kullanıcı Testi Bekleniyor — Stop Gate #2)

**Hedef:** Uygulama masaüstü `.exe` (Tauri 2) veya mobil uygulama (Flutter Android/iOS) olarak açıldığında, hiçbir proxy veya CDP uzaktan kontrol kanalı olmadan işletim sisteminin gerçek **`Edge WebView2`** / **`android.webkit.WebView`** / **`WKWebView`** bileşenini doğrudan uygulama penceresinin içerik dikdörtgenine gömmek ve `universal-capture.iife.js` ile sayfadaki şeritleri yakalamak.

#### Alt Adım 2.1 — Tauri v2 Native Child `WebView2` (`src-tauri`)
- **Değişecek / Eklenecek Dosyalar:**
  - `src/web-desktop/src-tauri/Cargo.toml`: `desktop-gui = ["dep:tauri", "tauri/unstable"]` ve kalıcı profil/URL doğrulama yardımcıları.
  - `src/web-desktop/src-tauri/src/child_browser.rs` *(Yeni modül)*:
    - `WebviewBuilder::new("wbtoon-embedded-browser", WebviewUrl::External(...))` ile ana pencere içine `window.add_child(...)` kullanarak gerçek `WebView2` ekler.
    - `initialization_script(include_str!("../../../packages/universal-capture/dist/universal-capture.iife.js"))` ile paylaşılan yakalama ve güvenlik kapısı betiğini her sayfaya enjekte eder (yalnızca pasif yardımcı API tanımlar; bot/bypass kodu yoktur).
    - SSRF kuralı: Sadece `http:` / `https:` dış adreslere izin verilir; özel IP / `localhost` (uygulama içi rotalar hariç) reddedilir.
    - Tauri Komutları: `wb_webview_open(url, bounds)`, `wb_webview_bounds(x, y, width, height)`, `wb_webview_navigate(url)`, `wb_webview_visibility(visible)`, `wb_webview_capture()`, `wb_webview_close()`.
    - Güvenli çıktı ayrıştırması için mevcut `webview_interceptor::parse_and_order_capture_payload` fonksiyonu yeniden kullanılır.
  - `src/web-desktop/src-tauri/src/main.rs`: `child_browser` modülünün ve komutların `.invoke_handler(...)` ile kaydedilmesi.
- **Rust Testleri:** Bounds doğrulama, URL şema/SSRF reddi ve `webview_interceptor` sıralama + `safety_blocked` entegrasyon testleri (`cargo test`).

#### Alt Adım 2.2 — Angular `DesktopBridgeService` ve Katman Çakışma Yönetimi
- **Yeni Servis:** `src/web-desktop/src/app/core/services/desktop-bridge.service.ts`
  - `window.__TAURI_INTERNALS__` varlığını tespit eder (`isTauriDesktop()`). Normal web tarayıcısında çalışırken hata vermeden Yöntem B akışında kalır.
- **Güncellenecek Dosya:** `src/web-desktop/src/app/features/browser-workspace/browser-workspace.component.ts`
  - Tauri ortamında `ResizeObserver` ile tarayıcı alanının `(x, y, width, height)` koordinatlarını piksel hassasiyetinde `wb_webview_bounds`'a bildirir.
  - *Kritik Mimari Detay (Occlusion):* Native `WebView2` penceresi HTML elemanlarının **üstünde** çizildiği için; kullanıcı ayar/araç çekmecesini açtığında veya başka sekmeye (`02 // GÖRSEL YAKALAYICI`, okuyucu) geçtiğinde `wb_webview_visibility(false)` çağrılıp native katman gizlenir.

#### Alt Adım 2.3 — Mobil (`Flutter`) Gerçek `WebView` Köprüsü
- **Değişecek Dosyalar:**
  - `src/mobile/pubspec.yaml` & Android/iOS native köprü dosyaları (`src/mobile/android/.../MainActivity.kt`, yeni `WbtoonPlatformWebView.kt`; `src/mobile/ios/.../WbtoonPlatformWebView.swift`):
    - **Android:** Standart `android.webkit.WebView` (`CookieManager.getInstance().setAcceptCookie(true)`, `javaScriptEnabled = true`), sayfa yüklendikten sonra `assets/js/universal-capture.iife.js` enjeksiyonu ve `@JavascriptInterface` üzerinden `com.wbtoon.mobile/browser` `MethodChannel`'ına `safety_blocked` / `strips_captured` JSON iletimi.
    - **iOS:** `WKWebView` + `WKUserScript` ile `universal-capture.iife.js` bağlantısı.
  - `src/mobile/lib/features/browser/mobile_browser_screen.dart`:
    - `MethodChannel` üzerinden gerçek `WebView` navigasyonu (`loadUrl`, `goBack`, `goForward`, `runCapture`) ve ortada gerçek web sayfasını gösteren `PlatformView` (`AndroidView` / `UiKitView`) alanı (widget test ortamları için güvenli fallback korunarak).
- **Testler:** `flutter analyze` (`0 issue`) ve `flutter test` (`mobile_browser_screen` dahil genişletilmiş widget testleri).

#### Alt Adım 2.4 — Aşama 2 Doğrulama, Devir ve Durma
- **Testler:** `infra/scripts/quality-gate.ps1` (`cargo test` + `ng build`/Vitest + `flutter test` + .NET/Python dahil tüm kapılar PASS).
- **Devir & Git:** `DURUM_VE_DEVIR.md` güncellenir, commit & push yapılır.
- **🛑 DURMA NOKTASI #2:** Burada durulur ve senden **"Masaüstü Tauri/Mobil WebView'ı test ettim, Aşama 3'e (Yöntem A Chrome Eklentisi) geç"** onayı beklenir.

---

### AŞAMA 3 (YÖNTEM A): Wbtoon Chrome / Edge Tarayıcı Eklentisi (`Manifest V3` — `src/browser-extension/`) — ✅ TAMAMLANDI (`Devir #016`)

**Hedef:** Asura Scans veya herhangi bir webtoon sitesini kendi normal Chrome/Edge sekmesinde açan kullanıcının, sekmeden hiç çıkmadan tek tıkla bölüm panellerini **yerel `http://127.0.0.1:5301` sunucumuza** gönderip sayfa içindeki panelleri olduğu yerde Türkçe çevirili görsellerle (Orijinal ↔ Türkçe geçişli) değiştirebilmesi ve bölümü Wbtoon `OKU` kütüphanesine kaydedebilmesi.

#### Alt Adım 3.1 — `src/browser-extension/` Manifest V3 Paket İskeleti
- **Yeni Dizin ve Dosyalar:**
  - `src/browser-extension/manifest.json` (`manifest_version: 3`, `permissions: ["activeTab", "scripting", "storage"]`, `host_permissions: ["http://127.0.0.1/*", "http://localhost/*"]` — site izinleri kullanıcı aktif sekmede tıkladığında `activeTab` ile en dar kapsamda alınır; mağaza gizlilik politikasına tam uyumludur).
  - `src/browser-extension/package.json`, `tsconfig.json`, `vitest.config.ts`
  - `esbuild` çıktısı: `dist/` klasörüne paketlenmiş Chrome/Edge uzantısı (`chrome://extensions` → **Paketlenmemiş öğe yükle** için doğrudan hazır).

#### Alt Adım 3.2 — İçerik Betiği (`content-script.ts`) ve Yerinde Çeviri Katmanı
- **Paylaşılan Çekirdek Kullanımı:** Doğrudan `@wbtoon/universal-capture` (`checkSafetyGate`, `rankVisibleStrips`, `detectChapterLinks`, `runControlledScrollCapture`) fonksiyonlarını içe aktarır.
- **Kullanıcı Arayüzü (60-30-10 Keskin Şerit):**
  - Sayfanın sağ alt köşesinde Shadow DOM içinde izole edilmiş, sayfa CSS'iyle çakışmayan keskin buton grubu:
    - `[ WB // BÖLÜMÜ ÇEVİR ]`
    - `[ ORİJİNAL ↔ TÜRKÇE ]` (çeviri bittikten sonra paneller arası tek tıkla kıyas)
    - `[ KÜTÜPHANEYE AÇ ]` (Wbtoon `/reader` sayfasına geçiş)
- **Güvenli Çeviri Akışı:**
  1. `checkSafetyGate()` kontrolü yapılır; doğrulama kapısı varsa eklenti uyarı verip durur.
  2. `IntersectionObserver` + `rankVisibleStrips()` ile sayfadaki tüm çizgi roman panelleri sırayla toplanır (`<img>` piksel verisi tarayıcının mevcut sekme oturumunda zaten yüklü olduğu için dış sunucunun bot korumasına ikinci bir istek atmaya bile gerek kalmadan `<canvas>`/`fetch(..., { credentials: 'include' })` üzerinden yüksek kalitede okunur).
  3. Çevrilmiş görseller geldiğinde orijinal `<img>` elemanının boyutuna oturan, düzeni bozmayan `data-wbtoon-overlay` katmanı ile sayfada yerinde gösterilir.

#### Alt Adım 3.3 — Arka Plan Service Worker (`background.ts`) & Açılır Pencere (`popup.html` / `popup.ts`)
- **`popup.html` / `popup.ts`:**
  - Sunucu Adresi (varsayılan `http://127.0.0.1:5301`), Seri Adı (sayfa `<title>` üzerinden otomatik doldurulan ama düzenlenebilen), Kaynak Dil (`KO` / `JA` / `EN` / `AUTO`), Hedef Dil (`TR`), Çeviri Profili (`Hızlı` / `Dengeli` / `Ultra`).
  - API canlı sağlık rozeti (`/health` üzerinden yeşil/kırmızı durum).
- **`background.ts`:**
  - Sekmeden gelen panel `Blob`/`ArrayBuffer` dosyalarını `FormData` ile `POST /api/v1/translate/pages` uç noktasına yollar (`X-Wbtoon-Client: browser-extension`).
  - Çevrilen sayfa çıktılarını (`/api/v1/storage/files/...`) güvenli şekilde içerik betiğine geri gönderir; böylece sayfa `CSP` kısıtlamalarından etkilenmeden görseller gösterilir.

#### Alt Adım 3.4 — .NET API CORS Uyumu, Kalite Kapısı Entegrasyonu ve Kurulum Rehberi
- **Değişecek Dosya:** `src/backend/Wbtoon.Api/Program.cs`
  - Yerel Chrome/Edge eklenti kökenlerinin (`chrome-extension://*`, `extension://*`) yalnızca kullanıcı yapılandırmasıyla veya yerel eklenti başlığıyla güvenli CORS erişimi verecek şekilde politika güncellemesi (genel internet sitelerine açık wildcard CORS açılmadan).
- **Kalite Kapısı Güncellemesi:** `infra/scripts/quality-gate.ps1` ve `infra/scripts/verify-store-compliance.ps1` içine `src/browser-extension` TypeScript kontrolü (`tsc --noEmit`), `esbuild` paketi ve Vitest test adımı + gizlilik izin denetimi eklenir.
- **Testler:** `src/browser-extension/tests/` altında DOM yakalama, Shadow DOM yerinde katman değiştirme ve `checkSafetyGate` engelleme testleri.
- **Devir & Git:** `DURUM_VE_DEVIR.md` güncellenir, commit & push yapılır.
- **🛑 DURMA NOKTASI #3:** Chrome/Edge üzerinde eklenti yüklenip gerçek sitelerde test edilerek 3 aşamalı plan tamamlanır.

---

## Bölüm 5 — Aşamalar Arası Zorunlu Kontrol Listesi (Her Aşama Sonu)

Her aşama (`1. B`, `2. C`, `3. A`) bitirildiğinde yalnızca aşağıdaki maddelerin tamamı eksiksiz geçtiğinde kullanıcıya **"Test için hazır, onay bekliyorum"** bildirimi yapılır:
1. O aşamanın yeni birim ve entegrasyon testleri yazıldı ve `PASS` oldu.
2. `infra/scripts/quality-gate.ps1` tüm aşamaları (`0` Uyarı / `0` Hata) geçti.
3. Çalışan yerel servisler (`4400`, `5301`, `5305`) canlı olarak doğrulandı.
4. [DURUM_VE_DEVIR.md](file:///d:/wbtoon/DURUM_VE_DEVIR.md) yeni devir numarasıyla güncellendi.
5. Değişiklikler commitlenip `origin/main` dalına pushlandı.
6. Geliştirme durdurulup kullanıcının canlı testi ve sonraki aşama onayı istendi.
