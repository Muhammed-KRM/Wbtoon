using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net;
using System.Net.Http.Json;
using System.Net.Sockets;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Wbtoon.Application.Interfaces;

namespace Wbtoon.Infrastructure.Services;

public interface ICdpSessionDriver : IAsyncDisposable
{
    bool IsConnected { get; }
    string CurrentUrl { get; }
    string? LatestFrameBase64 { get; }
    event Action<string, string>? FrameReceived;

    Task NavigateAsync(string url, CancellationToken ct = default);
    Task SetDocumentHtmlAsync(string html, CancellationToken ct = default);
    Task<string> CaptureScreenshotBase64Async(CancellationToken ct = default);
    Task DispatchInputAsync(BrowserSessionInputDto input, CancellationToken ct = default);
    Task<JsonElement> EvaluateJsonAsync(string expression, bool awaitPromise = false, CancellationToken ct = default);
}

public interface ICdpSessionDriverFactory
{
    bool IsBrowserBinaryAvailable();
    Task<ICdpSessionDriver> CreateAsync(string sessionId, int width, int height, CancellationToken ct = default);
}

public sealed class CdpBrowserSessionService(
    IServiceScopeFactory scopeFactory,
    IBrowserSessionFrameNotifier frameNotifier,
    IDiagnosticTracer tracer,
    ICdpSessionDriverFactory? driverFactory = null,
    Func<string, Task<IPAddress[]>>? dnsResolver = null) : IBrowserSessionService, IAsyncDisposable
{
    private const int MaxActiveSessions = 4;

    private static readonly JsonSerializerOptions JsonOpts = new(JsonSerializerDefaults.Web);

    private readonly ICdpSessionDriverFactory _factory = driverFactory ?? new ProcessCdpSessionDriverFactory();
    private readonly ConcurrentDictionary<string, SessionEntry> _sessions = new(StringComparer.Ordinal);
    private readonly SemaphoreSlim _lifecycleGate = new(1, 1);

    private sealed class SessionEntry(string sessionId, Guid userId, int width, int height, ICdpSessionDriver driver)
    {
        public string SessionId { get; } = sessionId;
        public Guid UserId { get; } = userId;
        public int Width { get; set; } = Math.Clamp(width, 640, 1920);
        public int Height { get; set; } = Math.Clamp(height, 480, 1440);
        public ICdpSessionDriver Driver { get; } = driver;
        public SemaphoreSlim CommandLock { get; } = new(1, 1);
        public string CurrentUrl { get; set; } = "about:blank";
        public string Title { get; set; } = "Wbtoon Canlı Tarayıcı";
        public bool SafetyBlocked { get; set; }
        public string? SafetyReason { get; set; }
        public string? LastFrameBase64 { get; set; }
        public List<BrowserImageCandidateDto> Images { get; set; } = [];
        public List<BrowserLinkCandidateDto> Links { get; set; } = [];
        public DateTime LastTouchedUtc { get; set; } = DateTime.UtcNow;
    }

    public async Task<BrowserSessionStateDto> OpenOrNavigateAsync(
        Guid userId,
        BrowserSessionOpenRequestDto request,
        Guid? traceId = null,
        CancellationToken ct = default)
    {
        var ownsTrace = traceId is null || traceId == Guid.Empty;
        var activeTrace = ownsTrace ? tracer.StartTrace("BrowserSession.OpenOrNavigate", "browser", userId) : traceId!.Value;
        var sw = Stopwatch.StartNew();

        try
        {
            var trimmed = (request.UrlOrQuery ?? string.Empty).Trim();
            var isStartPage = BrowserProxyService.IsDefaultStartPage(trimmed);
            Uri? safeTargetUri = null;
            if (!isStartPage)
            {
                safeTargetUri = BrowserProxyService.NormalizeAndUnwrapUrlOrSearch(trimmed);
                await BrowserProxyService.ValidateSafePublicUriAsync(safeTargetUri, dnsResolver, ct);
            }

            if (!_factory.IsBrowserBinaryAvailable())
            {
                // Graceful fallback to static HTML inspector when Chromium binary is missing
                await using var scope = scopeFactory.CreateAsyncScope();
                var proxyService = scope.ServiceProvider.GetRequiredService<IBrowserProxyService>();
                var fallbackInspect = await proxyService.InspectPageAsync(userId, trimmed, activeTrace, ct);
                sw.Stop();
                if (ownsTrace) tracer.CompleteTrace(activeTrace, fallbackInspect.SafetyBlocked ? "Blocked" : "Success", sw.ElapsedMilliseconds);
                return new BrowserSessionStateDto(
                    request.SessionId ?? Guid.NewGuid().ToString("N"),
                    fallbackInspect.FinalUrl,
                    fallbackInspect.Title,
                    request.ViewportWidth,
                    request.ViewportHeight,
                    LiveEngineAvailable: false,
                    fallbackInspect.SafetyBlocked,
                    fallbackInspect.SafetyReason,
                    null,
                    fallbackInspect.Images,
                    fallbackInspect.Links);
            }

            var entry = await GetOrCreateSessionAsync(userId, request, ct);
            await entry.CommandLock.WaitAsync(ct);
            try
            {
                entry.LastTouchedUtc = DateTime.UtcNow;
                if (isStartPage)
                {
                    await entry.Driver.SetDocumentHtmlAsync(BuildLiveStartHubHtml(), ct);
                    entry.CurrentUrl = "https://www.google.com";
                }
                else
                {
                    await entry.Driver.NavigateAsync(safeTargetUri!.AbsoluteUri, ct);
                    await Task.Delay(550, ct);
                }

                await RefreshEntrySnapshotAsync(entry, ct);
            }
            finally
            {
                entry.CommandLock.Release();
            }

            sw.Stop();
            tracer.RecordStep(new FunctionStepRecord(
                activeTrace, "Wbtoon.Infrastructure", nameof(CdpBrowserSessionService), nameof(OpenOrNavigateAsync),
                new { target = safeTargetUri?.AbsoluteUri ?? "start-hub" },
                new { entry.CurrentUrl, entry.SafetyBlocked },
                new { imageCount = entry.Images.Count, linkCount = entry.Links.Count },
                (int)sw.ElapsedMilliseconds));
            if (ownsTrace) tracer.CompleteTrace(activeTrace, entry.SafetyBlocked ? "Blocked" : "Success", sw.ElapsedMilliseconds);

            return ToStateDto(entry, liveAvailable: true);
        }
        catch (Exception ex)
        {
            sw.Stop();
            tracer.RecordException(new ExceptionRecord(
                activeTrace, "Wbtoon.Infrastructure", nameof(CdpBrowserSessionService), nameof(OpenOrNavigateAsync), ex, new { request.UrlOrQuery }));
            if (ownsTrace) tracer.CompleteTrace(activeTrace, "Failed", sw.ElapsedMilliseconds);
            throw;
        }
    }

    public async Task<BrowserSessionStateDto?> GetStateAsync(string sessionId, CancellationToken ct = default)
    {
        if (!_sessions.TryGetValue(sessionId, out var entry))
            return null;

        await entry.CommandLock.WaitAsync(ct);
        try
        {
            return ToStateDto(entry, liveAvailable: true);
        }
        finally
        {
            entry.CommandLock.Release();
        }
    }

    public async Task<BrowserSessionStateDto> SendInputAsync(
        Guid userId,
        string sessionId,
        BrowserSessionInputDto input,
        CancellationToken ct = default)
    {
        if (!_sessions.TryGetValue(sessionId, out var entry))
            throw new KeyNotFoundException($"Browser session '{sessionId}' not found.");

        await entry.CommandLock.WaitAsync(ct);
        try
        {
            entry.LastTouchedUtc = DateTime.UtcNow;
            await entry.Driver.DispatchInputAsync(input, ct);

            // Allow click navigations / scrolling / painting to settle briefly
            var waitMs = input.Type.Equals("click", StringComparison.OrdinalIgnoreCase)
                || input.Type.Equals("back", StringComparison.OrdinalIgnoreCase)
                || input.Type.Equals("forward", StringComparison.OrdinalIgnoreCase)
                || input.Type.Equals("reload", StringComparison.OrdinalIgnoreCase)
                ? 450 : 180;
            await Task.Delay(waitMs, ct);

            await RefreshEntrySnapshotAsync(entry, ct);

            if (!string.IsNullOrWhiteSpace(entry.CurrentUrl)
                && entry.CurrentUrl.StartsWith("http", StringComparison.OrdinalIgnoreCase))
            {
                var uri = new Uri(entry.CurrentUrl);
                var unwrapped = BrowserProxyService.TryUnwrapRedirectUri(uri);
                if (unwrapped is not null)
                {
                    await BrowserProxyService.ValidateSafePublicUriAsync(unwrapped, dnsResolver, ct);
                    await entry.Driver.NavigateAsync(unwrapped.AbsoluteUri, ct);
                    await Task.Delay(500, ct);
                    await RefreshEntrySnapshotAsync(entry, ct);
                }
                else
                {
                    await BrowserProxyService.ValidateSafePublicUriAsync(uri, dnsResolver, ct);
                }
            }

            return ToStateDto(entry, liveAvailable: true);
        }
        finally
        {
            entry.CommandLock.Release();
        }
    }

    public async Task<BrowserSessionStateDto> CaptureDomStripsAsync(
        Guid userId,
        string sessionId,
        Guid? traceId = null,
        CancellationToken ct = default)
    {
        if (!_sessions.TryGetValue(sessionId, out var entry))
            throw new KeyNotFoundException($"Browser session '{sessionId}' not found.");

        var ownsTrace = traceId is null || traceId == Guid.Empty;
        var activeTrace = ownsTrace ? tracer.StartTrace("BrowserSession.CaptureDomStrips", "browser", userId) : traceId!.Value;
        var sw = Stopwatch.StartNew();

        await entry.CommandLock.WaitAsync(ct);
        try
        {
            entry.LastTouchedUtc = DateTime.UtcNow;
            await RefreshEntrySnapshotAsync(entry, ct);
            sw.Stop();
            if (ownsTrace) tracer.CompleteTrace(activeTrace, entry.SafetyBlocked ? "Blocked" : "Success", sw.ElapsedMilliseconds);
            return ToStateDto(entry, liveAvailable: true);
        }
        catch (Exception ex)
        {
            sw.Stop();
            tracer.RecordException(new ExceptionRecord(
                activeTrace, "Wbtoon.Infrastructure", nameof(CdpBrowserSessionService), nameof(CaptureDomStripsAsync), ex, new { sessionId }));
            if (ownsTrace) tracer.CompleteTrace(activeTrace, "Failed", sw.ElapsedMilliseconds);
            throw;
        }
        finally
        {
            entry.CommandLock.Release();
        }
    }

    public async Task<TranslatePagesResponseDto> TranslateSessionStripsAsync(
        Guid userId,
        string sessionId,
        TranslateBrowserSessionRequestDto request,
        Guid? traceId = null,
        CancellationToken ct = default)
    {
        if (!_sessions.TryGetValue(sessionId, out var entry))
            throw new KeyNotFoundException($"Browser session '{sessionId}' not found.");

        var ownsTrace = traceId is null || traceId == Guid.Empty;
        var activeTrace = ownsTrace ? tracer.StartTrace("BrowserSession.TranslateStrips", "browser", userId) : traceId!.Value;
        var sw = Stopwatch.StartNew();
        var streams = new List<Stream>();

        try
        {
            List<string> targetUrls;
            string pageUrl;
            Dictionary<string, (byte[] Bytes, string ContentType)> browserFetched;

            await entry.CommandLock.WaitAsync(ct);
            try
            {
                await RefreshEntrySnapshotAsync(entry, ct);
                if (entry.SafetyBlocked)
                    throw new InvalidOperationException(entry.SafetyReason ?? "Doğrulama kapısı nedeniyle yakalama durduruldu.");

                pageUrl = entry.CurrentUrl;
                targetUrls = (request.SelectedImageUrls is { Count: > 0 }
                        ? request.SelectedImageUrls
                        : entry.Images.Select(i => i.Url).ToList())
                    .Where(u => !string.IsNullOrWhiteSpace(u))
                    .Take(35)
                    .ToList();

                if (targetUrls.Count == 0)
                    throw new InvalidOperationException("Yakalanabilecek tam çözünürlüklü çizgi roman görseli bulunamadı.");

                browserFetched = await TryExtractFullResImagesFromBrowserCacheAsync(entry.Driver, targetUrls, ct);
            }
            finally
            {
                entry.CommandLock.Release();
            }

            await using var txScope = scopeFactory.CreateAsyncScope();
            var proxyService = txScope.ServiceProvider.GetRequiredService<IBrowserProxyService>();
            var translationService = txScope.ServiceProvider.GetRequiredService<IPageTranslationService>();

            var inputs = new List<UploadedPageInput>();
            for (var i = 0; i < targetUrls.Count; i++)
            {
                var url = targetUrls[i];
                byte[] bytes;
                string contentType;

                if (browserFetched.TryGetValue(url, out var cached))
                {
                    (bytes, contentType) = cached;
                }
                else
                {
                    (bytes, contentType) = await proxyService.FetchRemoteImageAsync(url, pageUrl, ct);
                }

                var ms = new MemoryStream(bytes, writable: false);
                streams.Add(ms);
                var ext = contentType.Contains("jpeg", StringComparison.OrdinalIgnoreCase) ? ".jpg"
                    : contentType.Contains("webp", StringComparison.OrdinalIgnoreCase) ? ".webp" : ".png";
                inputs.Add(new UploadedPageInput(i, $"cdp_strip_{i + 1:000}{ext}", contentType, ms));
            }

            var translated = await translationService.TranslatePagesAsync(
                new TranslatePagesRequest(
                    userId,
                    string.IsNullOrWhiteSpace(request.SeriesTitle) ? entry.Title : request.SeriesTitle.Trim(),
                    request.ChapterNumber,
                    request.SourceLang,
                    request.TargetLang,
                    request.Profile,
                    inputs,
                    request.JobId ?? Guid.NewGuid(),
                    activeTrace),
                ct);

            sw.Stop();
            if (ownsTrace) tracer.CompleteTrace(activeTrace, "Success", sw.ElapsedMilliseconds);
            return translated;
        }
        catch (Exception ex)
        {
            sw.Stop();
            tracer.RecordException(new ExceptionRecord(
                activeTrace, "Wbtoon.Infrastructure", nameof(CdpBrowserSessionService), nameof(TranslateSessionStripsAsync), ex, new { sessionId }));
            if (ownsTrace) tracer.CompleteTrace(activeTrace, "Failed", sw.ElapsedMilliseconds);
            throw;
        }
        finally
        {
            foreach (var s in streams) await s.DisposeAsync();
        }
    }

    public async Task CloseSessionAsync(string sessionId)
    {
        if (_sessions.TryRemove(sessionId, out var removed))
        {
            await removed.Driver.DisposeAsync();
            removed.CommandLock.Dispose();
        }
    }

    public async ValueTask DisposeAsync()
    {
        foreach (var key in _sessions.Keys.ToList())
            await CloseSessionAsync(key);
        _lifecycleGate.Dispose();
    }

    private async Task<SessionEntry> GetOrCreateSessionAsync(
        Guid userId,
        BrowserSessionOpenRequestDto request,
        CancellationToken ct)
    {
        if (!string.IsNullOrWhiteSpace(request.SessionId)
            && _sessions.TryGetValue(request.SessionId.Trim(), out var existing)
            && existing.Driver.IsConnected)
        {
            return existing;
        }

        await _lifecycleGate.WaitAsync(ct);
        try
        {
            if (_sessions.Count >= MaxActiveSessions)
            {
                var oldest = _sessions.Values.OrderBy(s => s.LastTouchedUtc).FirstOrDefault();
                if (oldest is not null)
                    await CloseSessionAsync(oldest.SessionId);
            }

            var sessionId = string.IsNullOrWhiteSpace(request.SessionId)
                ? Guid.NewGuid().ToString("N")
                : request.SessionId.Trim();
            var width = Math.Clamp(request.ViewportWidth, 640, 1920);
            var height = Math.Clamp(request.ViewportHeight, 480, 1440);

            var driver = await _factory.CreateAsync(sessionId, width, height, ct);
            var created = new SessionEntry(sessionId, userId, width, height, driver);

            driver.FrameReceived += (base64, frameUrl) =>
            {
                created.LastFrameBase64 = base64;
                if (!string.IsNullOrWhiteSpace(frameUrl) && !frameUrl.StartsWith("about:", StringComparison.OrdinalIgnoreCase))
                    created.CurrentUrl = frameUrl;
                _ = frameNotifier.NotifyFrameAsync(
                    created.SessionId, base64, created.CurrentUrl, created.Title,
                    created.SafetyBlocked, created.SafetyReason, CancellationToken.None);
            };

            _sessions[sessionId] = created;
            return created;
        }
        finally
        {
            _lifecycleGate.Release();
        }
    }

    private async Task RefreshEntrySnapshotAsync(SessionEntry entry, CancellationToken ct)
    {
        var domJson = await entry.Driver.EvaluateJsonAsync(BuildDomInspectJs(), awaitPromise: false, ct);
        if (domJson.ValueKind == JsonValueKind.Object)
        {
            var url = domJson.TryGetProperty("url", out var uProp) ? uProp.GetString() : null;
            var title = domJson.TryGetProperty("title", out var tProp) ? tProp.GetString() : null;
            var blocked = domJson.TryGetProperty("safetyBlocked", out var bProp) && bProp.ValueKind == JsonValueKind.True;
            var reason = domJson.TryGetProperty("safetyReason", out var rProp) ? rProp.GetString() : null;

            if (!string.IsNullOrWhiteSpace(url) && !url.StartsWith("about:", StringComparison.OrdinalIgnoreCase))
                entry.CurrentUrl = url;
            if (!string.IsNullOrWhiteSpace(title))
                entry.Title = title;

            entry.SafetyBlocked = blocked || (!string.IsNullOrWhiteSpace(title) && BrowserProxyService.ContainsChallengeSignature(title));
            entry.SafetyReason = entry.SafetyBlocked
                ? (reason ?? "Site doğrulama veya güvenlik kapısı (CAPTCHA/Turnstile) gösterdi; otomasyon durduruldu.")
                : null;

            if (entry.SafetyBlocked)
            {
                entry.Images = [];
                entry.Links = [];
            }
            else
            {
                entry.Images = ParseImagesFromDom(domJson);
                entry.Links = ParseLinksFromDom(domJson);
            }
        }

        var frame = await entry.Driver.CaptureScreenshotBase64Async(ct);
        if (!string.IsNullOrWhiteSpace(frame))
            entry.LastFrameBase64 = frame;

        if (!string.IsNullOrWhiteSpace(entry.LastFrameBase64))
        {
            await frameNotifier.NotifyFrameAsync(
                entry.SessionId, entry.LastFrameBase64, entry.CurrentUrl, entry.Title,
                entry.SafetyBlocked, entry.SafetyReason, ct);
        }
    }

    private static List<BrowserImageCandidateDto> ParseImagesFromDom(JsonElement dom)
    {
        var list = new List<BrowserImageCandidateDto>();
        if (!dom.TryGetProperty("images", out var arr) || arr.ValueKind != JsonValueKind.Array)
            return list;

        var idx = 0;
        foreach (var item in arr.EnumerateArray())
        {
            var url = item.TryGetProperty("url", out var up) ? up.GetString() : null;
            if (string.IsNullOrWhiteSpace(url)) continue;
            var alt = item.TryGetProperty("alt", out var ap) ? ap.GetString() : null;
            list.Add(new BrowserImageCandidateDto(idx++, url, alt));
        }
        return list;
    }

    private static List<BrowserLinkCandidateDto> ParseLinksFromDom(JsonElement dom)
    {
        var list = new List<BrowserLinkCandidateDto>();
        if (!dom.TryGetProperty("links", out var arr) || arr.ValueKind != JsonValueKind.Array)
            return list;

        foreach (var item in arr.EnumerateArray())
        {
            var rawUrl = item.TryGetProperty("url", out var up) ? up.GetString() : null;
            var text = item.TryGetProperty("text", out var tp) ? tp.GetString() : null;
            if (string.IsNullOrWhiteSpace(rawUrl) || !Uri.TryCreate(rawUrl, UriKind.Absolute, out var abs))
                continue;
            abs = BrowserProxyService.TryUnwrapRedirectUri(abs) ?? abs;
            var isChapter = item.TryGetProperty("isChapterLink", out var cp) && cp.ValueKind == JsonValueKind.True;
            list.Add(new BrowserLinkCandidateDto(string.IsNullOrWhiteSpace(text) ? abs.Host : text, abs.AbsoluteUri, isChapter));
        }
        return [.. list.OrderByDescending(l => l.IsChapterLink)];
    }

    private static async Task<Dictionary<string, (byte[] Bytes, string ContentType)>> TryExtractFullResImagesFromBrowserCacheAsync(
        ICdpSessionDriver driver,
        IReadOnlyList<string> urls,
        CancellationToken ct)
    {
        var result = new Dictionary<string, (byte[] Bytes, string ContentType)>(StringComparer.OrdinalIgnoreCase);
        var urlsJson = JsonSerializer.Serialize(urls, JsonOpts);
        var js = $$"""
            (async () => {
              const targetUrls = {{urlsJson}};
              const out = [];
              for (const u of targetUrls) {
                try {
                  const res = await fetch(u, { credentials: 'include', cache: 'force-cache' });
                  if (!res.ok) continue;
                  const blob = await res.blob();
                  const buf = await blob.arrayBuffer();
                  const bytes = new Uint8Array(buf);
                  let bin = '';
                  const chunk = 0x8000;
                  for (let i = 0; i < bytes.length; i += chunk) {
                    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
                  }
                  out.push({ url: u, contentType: blob.type || 'image/png', base64: btoa(bin) });
                } catch (_) {
                  // Cross-origin without CORS falls back to server HttpClient with Referer
                }
              }
              return out;
            })()
            """;

        try
        {
            var json = await driver.EvaluateJsonAsync(js, awaitPromise: true, ct);
            if (json.ValueKind == JsonValueKind.Array)
            {
                foreach (var item in json.EnumerateArray())
                {
                    var u = item.TryGetProperty("url", out var up) ? up.GetString() : null;
                    var b64 = item.TryGetProperty("base64", out var bp) ? bp.GetString() : null;
                    var ctType = item.TryGetProperty("contentType", out var cp) ? cp.GetString() : "image/png";
                    if (string.IsNullOrWhiteSpace(u) || string.IsNullOrWhiteSpace(b64)) continue;
                    result[u] = (Convert.FromBase64String(b64), ctType ?? "image/png");
                }
            }
        }
        catch
        {
            // Fallback to server-side Referer download
        }

        return result;
    }

    private static BrowserSessionStateDto ToStateDto(SessionEntry e, bool liveAvailable) => new(
        e.SessionId,
        e.CurrentUrl,
        e.Title,
        e.Width,
        e.Height,
        liveAvailable,
        e.SafetyBlocked,
        e.SafetyReason,
        e.LastFrameBase64,
        e.Images,
        e.Links);

    private static string BuildDomInspectJs() => """
        (() => {
          const title = document.title || location.hostname || 'Web';
          const bodyText = (document.body ? (document.body.innerText || '') : '').slice(0, 4000).toLowerCase();
          const hasTurnstile = !!document.querySelector('iframe[src*="turnstile"], iframe[src*="challenges.cloudflare"], .cf-turnstile, .g-recaptcha, .h-captcha, #challenge-running');
          const sigs = ['just a moment...', 'attention required! | cloudflare', 'verify you are human', 'checking your browser before accessing'];
          const hit = sigs.find(s => title.toLowerCase().includes(s) || bodyText.includes(s));
          if (hasTurnstile || hit) {
            return {
              url: location.href,
              title,
              safetyBlocked: true,
              safetyReason: 'Site güvenlik veya insan doğrulama kapısı (Cloudflare / CAPTCHA) gösterdi. Otomasyon güvenlik kuralı gereği durduruldu.',
              images: [],
              links: []
            };
          }

          const ignored = ['.svg', 'favicon', 'avatar', 'logo', 'icon', 'emoji', 'spinner', 'blank.gif', '1x1'];
          const seenImg = new Set();
          const candidates = [];
          document.querySelectorAll('img').forEach(img => {
            const raw = img.currentSrc || img.getAttribute('data-src') || img.getAttribute('data-lazy-src') || img.getAttribute('data-original') || img.src || '';
            if (!raw || raw.startsWith('data:')) return;
            let abs = '';
            try { abs = new URL(raw, location.href).href; } catch { return; }
            const lower = abs.toLowerCase();
            if (ignored.some(h => lower.includes(h))) return;
            if (seenImg.has(abs)) return;
            const rect = img.getBoundingClientRect();
            const w = Math.max(img.naturalWidth || 0, Math.round(rect.width || 0));
            const h = Math.max(img.naturalHeight || 0, Math.round(rect.height || 0));
            if ((w > 0 && w < 180) && (h > 0 && h < 180)) return;
            seenImg.add(abs);
            candidates.push({
              url: abs,
              alt: (img.alt || '').trim() || null,
              docTop: Math.round(rect.top + window.scrollY),
              docLeft: Math.round(rect.left + window.scrollX)
            });
          });
          candidates.sort((a, b) => (a.docTop - b.docTop) || (a.docLeft - b.docLeft));

          const seenLink = new Set();
          const links = [];
          const chRe = /(chapter|episode|bolum|bölüm|\bch[-_ ]?\d+)/i;
          document.querySelectorAll('a[href]').forEach(a => {
            if (links.length >= 60) return;
            const href = a.getAttribute('href') || '';
            if (!href || href.startsWith('#') || href.startsWith('javascript:')) return;
            let abs = '';
            try { abs = new URL(href, location.href).href; } catch { return; }
            if (!abs.startsWith('http://') && !abs.startsWith('https://')) return;
            if (seenLink.has(abs)) return;
            seenLink.add(abs);
            const text = (a.innerText || a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 64) || abs;
            links.push({ url: abs, text, isChapterLink: chRe.test(abs) || chRe.test(text) });
          });

          return {
            url: location.href,
            title,
            safetyBlocked: false,
            safetyReason: null,
            images: candidates.slice(0, 60).map(({ url, alt }) => ({ url, alt })),
            links
          };
        })()
        """;

    private static string BuildLiveStartHubHtml() => """
        <!doctype html><html><head><meta charset="utf-8"><title>Wbtoon Canlı Tarayıcı</title>
        <style>
          body { background:#161513; color:#f0ece1; font-family:Consolas,monospace; margin:0; padding:28px; }
          .box { border:2px solid #e6e0d4; background:#1f1e1b; padding:18px; margin-bottom:16px; }
          h1 { color:#e04328; margin:0 0 8px 0; font-size:20px; }
          a.btn { display:inline-block; background:#e04328; color:#fff; padding:8px 14px; text-decoration:none; font-weight:bold; margin:6px 8px 0 0; border:2px solid #f0ece1; }
        </style></head><body>
          <div class="box">
            <h1>WBTOON CANLI CHROMIUM MOTORU AKTİF</h1>
            <p>Gerçek tarayıcı oturumu çalışıyor. Yukarıdaki adres çubuğuna site URL'si (ör. <code>https://xkcd.com</code>) veya aranacak seri adını yazabilir, ya da doğrudan aşağıdaki bağlantılara tıklayabilirsin.</p>
            <a class="btn" href="https://xkcd.com">xkcd.com Aç</a>
            <a class="btn" href="https://lite.duckduckgo.com/lite/">DuckDuckGo Arama</a>
          </div>
          <div class="box">
            <strong>Yüksek Çözünürlüklü Yakalama + Güvenlik Kuralı:</strong>
            <p>Sayfa içinde kaydırıp tıkladığında görseller tarayıcı önbelleğinden orijinal çözünürlükte alınır (ekran görüntüsü değildir). CAPTCHA/Turnstile kapısı çıkarsa otomasyon durur; bu durumda Sekme 03 (Canlı Yansıtma) veya Aşama 2/3 tarayıcı modları kullanılabilir.</p>
          </div>
        </body></html>
        """;
}

public sealed class ProcessCdpSessionDriverFactory : ICdpSessionDriverFactory
{
    private static readonly string[] CandidatePaths = BuildCandidatePaths();

    public bool IsBrowserBinaryAvailable() => FindBrowserPath() is not null;

    public async Task<ICdpSessionDriver> CreateAsync(string sessionId, int width, int height, CancellationToken ct = default)
    {
        var binPath = FindBrowserPath()
            ?? throw new InvalidOperationException("No local Chrome or Edge binary found for CDP live browser mode.");
        return await ProcessCdpSessionDriver.LaunchAsync(binPath, sessionId, width, height, ct);
    }

    private static string? FindBrowserPath()
    {
        var envOverride = Environment.GetEnvironmentVariable("WBTOON_BROWSER_BIN");
        if (!string.IsNullOrWhiteSpace(envOverride) && File.Exists(envOverride))
            return envOverride;

        return CandidatePaths.FirstOrDefault(File.Exists);
    }

    private static string[] BuildCandidatePaths()
    {
        var pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        var pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
        var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        return
        [
            Path.Combine(pf, "Google", "Chrome", "Application", "chrome.exe"),
            Path.Combine(pf86, "Google", "Chrome", "Application", "chrome.exe"),
            Path.Combine(local, "Google", "Chrome", "Application", "chrome.exe"),
            Path.Combine(pf86, "Microsoft", "Edge", "Application", "msedge.exe"),
            Path.Combine(pf, "Microsoft", "Edge", "Application", "msedge.exe"),
        ];
    }
}

internal sealed class ProcessCdpSessionDriver : ICdpSessionDriver
{
    private readonly Process _process;
    private readonly string _profileDir;
    private readonly ClientWebSocket _ws = new();
    private readonly CancellationTokenSource _pumpCts = new();
    private readonly ConcurrentDictionary<int, TaskCompletionSource<JsonElement>> _pending = new();
    private Task? _receiveLoop;
    private int _nextId;
    private int _disposed;

    public bool IsConnected => _ws.State == WebSocketState.Open && !_process.HasExited;
    public string CurrentUrl { get; private set; } = "about:blank";
    public string? LatestFrameBase64 { get; private set; }
    public event Action<string, string>? FrameReceived;

    private ProcessCdpSessionDriver(Process process, string profileDir)
    {
        _process = process;
        _profileDir = profileDir;
    }

    public static async Task<ProcessCdpSessionDriver> LaunchAsync(
        string browserBinaryPath,
        string sessionId,
        int width,
        int height,
        CancellationToken ct)
    {
        var port = ReserveFreeLoopbackPort();
        var profileDir = Path.Combine(Path.GetTempPath(), "wbtoon-cdp", sessionId);
        Directory.CreateDirectory(profileDir);

        var psi = new ProcessStartInfo(browserBinaryPath)
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardError = true,
            RedirectStandardOutput = true,
        };
        psi.ArgumentList.Add("--headless=new");
        psi.ArgumentList.Add($"--remote-debugging-port={port}");
        psi.ArgumentList.Add("--remote-allow-origins=*");
        psi.ArgumentList.Add($"--user-data-dir={profileDir}");
        psi.ArgumentList.Add($"--window-size={width},{height}");
        psi.ArgumentList.Add("--no-first-run");
        psi.ArgumentList.Add("--no-default-browser-check");
        psi.ArgumentList.Add("--disable-gpu");
        psi.ArgumentList.Add("--mute-audio");
        psi.ArgumentList.Add("--hide-scrollbars");
        psi.ArgumentList.Add("about:blank");

        var proc = Process.Start(psi)
            ?? throw new InvalidOperationException("Failed to start browser process.");

        var driver = new ProcessCdpSessionDriver(proc, profileDir);
        try
        {
            var wsUrl = await WaitForDebuggerWsUrlAsync(port, ct);
            await driver._ws.ConnectAsync(new Uri(wsUrl), ct);
            driver._receiveLoop = Task.Run(() => driver.ReceiveLoopAsync(driver._pumpCts.Token));

            await driver.SendCommandAsync("Page.enable", null, ct);
            await driver.SendCommandAsync("Runtime.enable", null, ct);
            await driver.SendCommandAsync("Emulation.setDeviceMetricsOverride", new
            {
                width,
                height,
                deviceScaleFactor = 1,
                mobile = false,
            }, ct);
            await driver.SendCommandAsync("Page.startScreencast", new
            {
                format = "jpeg",
                quality = 75,
                maxWidth = width,
                maxHeight = height,
                everyNthFrame = 1,
            }, ct);

            return driver;
        }
        catch
        {
            await driver.DisposeAsync();
            throw;
        }
    }

    public async Task NavigateAsync(string url, CancellationToken ct = default)
    {
        CurrentUrl = url;
        await SendCommandAsync("Page.navigate", new { url }, ct);
    }

    public async Task SetDocumentHtmlAsync(string html, CancellationToken ct = default)
    {
        var tree = await SendCommandAsync("Page.getFrameTree", null, ct);
        var frameId = tree.GetProperty("frameTree").GetProperty("frame").GetProperty("id").GetString() ?? "";
        await SendCommandAsync("Page.setDocumentContent", new { frameId, html }, ct);
    }

    public async Task<string> CaptureScreenshotBase64Async(CancellationToken ct = default)
    {
        var res = await SendCommandAsync("Page.captureScreenshot", new { format = "jpeg", quality = 78 }, ct);
        var b64 = res.TryGetProperty("data", out var dataProp) ? dataProp.GetString() ?? "" : "";
        if (!string.IsNullOrWhiteSpace(b64))
            LatestFrameBase64 = b64;
        return b64;
    }

    public async Task DispatchInputAsync(BrowserSessionInputDto input, CancellationToken ct = default)
    {
        var kind = (input.Type ?? string.Empty).Trim().ToLowerInvariant();
        switch (kind)
        {
            case "click":
                await SendCommandAsync("Input.dispatchMouseEvent", new { type = "mouseMoved", x = input.X, y = input.Y }, ct);
                await SendCommandAsync("Input.dispatchMouseEvent", new { type = "mousePressed", x = input.X, y = input.Y, button = "left", clickCount = 1 }, ct);
                await SendCommandAsync("Input.dispatchMouseEvent", new { type = "mouseReleased", x = input.X, y = input.Y, button = "left", clickCount = 1 }, ct);
                break;

            case "wheel":
                await SendCommandAsync("Input.dispatchMouseEvent", new { type = "mouseWheel", x = input.X, y = input.Y, deltaX = input.DeltaX, deltaY = input.DeltaY }, ct);
                break;

            case "key":
                if (!string.IsNullOrEmpty(input.Text))
                {
                    await SendCommandAsync("Input.insertText", new { text = input.Text }, ct);
                }
                else if (!string.IsNullOrWhiteSpace(input.Key))
                {
                    var (code, vk) = MapKey(input.Key);
                    await SendCommandAsync("Input.dispatchKeyEvent", new { type = "keyDown", key = input.Key, code, windowsVirtualKeyCode = vk, nativeVirtualKeyCode = vk }, ct);
                    await SendCommandAsync("Input.dispatchKeyEvent", new { type = "keyUp", key = input.Key, code, windowsVirtualKeyCode = vk, nativeVirtualKeyCode = vk }, ct);
                }
                break;

            case "reload":
                await SendCommandAsync("Page.reload", new { ignoreCache = false }, ct);
                break;

            case "back":
            case "forward":
                var hist = await SendCommandAsync("Page.getNavigationHistory", null, ct);
                var idx = hist.GetProperty("currentIndex").GetInt32();
                var entries = hist.GetProperty("entries");
                var nextIdx = kind == "back" ? idx - 1 : idx + 1;
                if (nextIdx >= 0 && nextIdx < entries.GetArrayLength())
                {
                    var entryId = entries[nextIdx].GetProperty("id").GetInt32();
                    await SendCommandAsync("Page.navigateToHistoryEntry", new { entryId }, ct);
                }
                break;
        }
    }

    public async Task<JsonElement> EvaluateJsonAsync(string expression, bool awaitPromise = false, CancellationToken ct = default)
    {
        var res = await SendCommandAsync("Runtime.evaluate", new
        {
            expression,
            returnByValue = true,
            awaitPromise,
        }, ct);

        if (res.TryGetProperty("result", out var rObj) && rObj.TryGetProperty("value", out var val))
            return val.Clone();

        return default;
    }

    private async Task<JsonElement> SendCommandAsync(string method, object? parameters, CancellationToken ct)
    {
        if (_ws.State != WebSocketState.Open)
            throw new InvalidOperationException("CDP WebSocket is closed.");

        var id = Interlocked.Increment(ref _nextId);
        var tcs = new TaskCompletionSource<JsonElement>(TaskCreationOptions.RunContinuationsAsynchronously);
        _pending[id] = tcs;

        var payload = JsonSerializer.SerializeToUtf8Bytes(new Dictionary<string, object?>
        {
            ["id"] = id,
            ["method"] = method,
            ["params"] = parameters ?? new { },
        });

        using var reg = ct.Register(() => tcs.TrySetCanceled(ct));
        await _ws.SendAsync(payload, WebSocketMessageType.Text, endOfMessage: true, ct);
        return await tcs.Task.WaitAsync(TimeSpan.FromSeconds(15), ct);
    }

    private async Task ReceiveLoopAsync(CancellationToken ct)
    {
        var buf = new byte[32768];
        try
        {
            while (!ct.IsCancellationRequested && _ws.State == WebSocketState.Open)
            {
                using var ms = new MemoryStream();
                WebSocketReceiveResult result;
                do
                {
                    result = await _ws.ReceiveAsync(buf, ct);
                    if (result.MessageType == WebSocketMessageType.Close) return;
                    ms.Write(buf, 0, result.Count);
                } while (!result.EndOfMessage);

                if (ms.Length == 0) continue;
                using var doc = JsonDocument.Parse(ms.ToArray());
                var root = doc.RootElement;

                if (root.TryGetProperty("id", out var idProp) && idProp.TryGetInt32(out var id)
                    && _pending.TryRemove(id, out var tcs))
                {
                    if (root.TryGetProperty("error", out var err))
                    {
                        var msg = err.TryGetProperty("message", out var m) ? m.GetString() : "CDP error";
                        tcs.TrySetException(new InvalidOperationException(msg));
                    }
                    else if (root.TryGetProperty("result", out var res))
                    {
                        tcs.TrySetResult(res.Clone());
                    }
                    else
                    {
                        tcs.TrySetResult(default);
                    }
                    continue;
                }

                if (root.TryGetProperty("method", out var methodProp))
                {
                    var method = methodProp.GetString();
                    if (method == "Page.screencastFrame" && root.TryGetProperty("params", out var p))
                    {
                        var data = p.TryGetProperty("data", out var dp) ? dp.GetString() : null;
                        var sid = p.TryGetProperty("sessionId", out var sp) && sp.TryGetInt32(out var ackId) ? ackId : 0;
                        if (sid > 0)
                        {
                            _ = Task.Run(async () =>
                            {
                                try { await SendCommandAsync("Page.screencastFrameAck", new { sessionId = sid }, _pumpCts.Token); } catch { }
                            }, CancellationToken.None);
                        }
                        if (!string.IsNullOrWhiteSpace(data))
                        {
                            LatestFrameBase64 = data;
                            FrameReceived?.Invoke(data, CurrentUrl);
                        }
                    }
                    else if (method == "Page.frameNavigated" && root.TryGetProperty("params", out var fp)
                        && fp.TryGetProperty("frame", out var frameObj)
                        && !frameObj.TryGetProperty("parentId", out _)
                        && frameObj.TryGetProperty("url", out var urlProp))
                    {
                        var navUrl = urlProp.GetString();
                        if (!string.IsNullOrWhiteSpace(navUrl) && !navUrl.StartsWith("about:", StringComparison.OrdinalIgnoreCase))
                            CurrentUrl = navUrl;
                    }
                }
            }
        }
        catch
        {
            foreach (var kv in _pending) kv.Value.TrySetCanceled();
        }
    }

    public async ValueTask DisposeAsync()
    {
        if (Interlocked.Exchange(ref _disposed, 1) != 0) return;

        _pumpCts.Cancel();
        try
        {
            if (_ws.State == WebSocketState.Open)
                await _ws.CloseAsync(WebSocketCloseStatus.NormalClosure, "closing", CancellationToken.None);
        }
        catch { }

        _ws.Dispose();
        _pumpCts.Dispose();

        try
        {
            if (!_process.HasExited)
                _process.Kill(entireProcessTree: true);
        }
        catch { }

        _process.Dispose();

        try
        {
            if (Directory.Exists(_profileDir))
                Directory.Delete(_profileDir, recursive: true);
        }
        catch { }

        if (_receiveLoop is not null)
        {
            try { await _receiveLoop; } catch { }
        }
    }

    private static int ReserveFreeLoopbackPort()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        listener.Stop();
        return port;
    }

    private static async Task<string> WaitForDebuggerWsUrlAsync(int port, CancellationToken ct)
    {
        using var http = new HttpClient { Timeout = TimeSpan.FromSeconds(2) };
        var deadline = DateTime.UtcNow.AddSeconds(7);
        while (DateTime.UtcNow < deadline && !ct.IsCancellationRequested)
        {
            try
            {
                var targets = await http.GetFromJsonAsync<List<JsonElement>>($"http://127.0.0.1:{port}/json/list", ct);
                var page = targets?.FirstOrDefault(t =>
                    t.TryGetProperty("type", out var tp) && tp.GetString() == "page"
                    && t.TryGetProperty("webSocketDebuggerUrl", out _));
                if (page is { ValueKind: JsonValueKind.Object } found)
                {
                    var url = found.GetProperty("webSocketDebuggerUrl").GetString();
                    if (!string.IsNullOrWhiteSpace(url)) return url;
                }
            }
            catch { }

            await Task.Delay(150, ct);
        }
        throw new TimeoutException("Timed out waiting for headless browser CDP debugger WebSocket.");
    }

    private static (string Code, int Vk) MapKey(string key) => key switch
    {
        "Enter" => ("Enter", 13),
        "Backspace" => ("Backspace", 8),
        "Tab" => ("Tab", 9),
        "Escape" => ("Escape", 27),
        "ArrowDown" => ("ArrowDown", 40),
        "ArrowUp" => ("ArrowUp", 38),
        "ArrowLeft" => ("ArrowLeft", 37),
        "ArrowRight" => ("ArrowRight", 39),
        _ => (key, 0),
    };
}
