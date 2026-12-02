using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using Wbtoon.Application.Interfaces;

namespace Wbtoon.Infrastructure.Services;

public sealed partial class BrowserProxyService(
    IHttpClientFactory httpClientFactory,
    IPageTranslationService translationService,
    IDiagnosticTracer tracer,
    Func<string, Task<IPAddress[]>>? dnsResolver = null) : IBrowserProxyService
{
    private const int MaxHtmlBytes = 2 * 1024 * 1024;
    private const int MaxImageBytes = 20 * 1024 * 1024;

    private static readonly string[] ChallengeSignatures =
    [
        "cf-turnstile", "g-recaptcha", "h-captcha", "hcaptcha.com",
        "just a moment...", "attention required! | cloudflare", "verify you are human",
        "checking your browser before accessing"
    ];

    private static readonly string[] IgnoredImageHints =
    [
        ".svg", "favicon", "avatar", "logo", "icon", "emoji", "spinner", "blank.gif", "1x1"
    ];

    public async Task<BrowserInspectResponseDto> InspectPageAsync(
        Guid userId, string urlOrQuery, Guid? traceId = null, CancellationToken ct = default)
    {
        var ownsTrace = traceId is null || traceId == Guid.Empty;
        var activeTrace = ownsTrace ? tracer.StartTrace("BrowserProxy.InspectPage", "browser", userId) : traceId!.Value;
        var sw = Stopwatch.StartNew();

        try
        {
            var trimmed = (urlOrQuery ?? string.Empty).Trim();
            if (IsDefaultStartPage(trimmed))
            {
                sw.Stop();
                if (ownsTrace) tracer.CompleteTrace(activeTrace, "Success", sw.ElapsedMilliseconds);
                return BuildStartHubResponse(string.IsNullOrWhiteSpace(trimmed) ? "https://www.google.com" : trimmed);
            }

            var targetUri = NormalizeAndUnwrapUrlOrSearch(trimmed);
            await ValidateSafePublicUriAsync(targetUri, dnsResolver, ct);

            var client = CreateBrowserClient();
            HttpResponseMessage? resp = null;
            var html = string.Empty;
            var finalUri = targetUri;

            try
            {
                for (var hop = 0; hop < 3; hop++)
                {
                    resp?.Dispose();
                    resp = await client.GetAsync(finalUri, HttpCompletionOption.ResponseHeadersRead, ct);
                    finalUri = resp.RequestMessage?.RequestUri ?? finalUri;

                    var unwrappedFinal = TryUnwrapRedirectUri(finalUri);
                    if (unwrappedFinal is not null && !unwrappedFinal.Equals(finalUri))
                    {
                        finalUri = unwrappedFinal;
                        await ValidateSafePublicUriAsync(finalUri, dnsResolver, ct);
                        continue;
                    }

                    await ValidateSafePublicUriAsync(finalUri, dnsResolver, ct);
                    html = await ReadLimitedStringAsync(resp.Content, MaxHtmlBytes, ct);

                    var clientRedirect = TryExtractMetaOrJsRedirect(html, finalUri);
                    if (clientRedirect is not null && !clientRedirect.Equals(finalUri))
                    {
                        finalUri = clientRedirect;
                        await ValidateSafePublicUriAsync(finalUri, dnsResolver, ct);
                        continue;
                    }
                    break;
                }

                var status = (int)resp!.StatusCode;
                if (status is 401 or 403 or 429 or 503 || ContainsChallengeSignature(html))
                {
                    var reason = $"Site koruma veya doğrulama kapısı döndürdü (HTTP {status}). Otomasyon durduruldu; bu siteyi yan sekmede açıp 'Açık Sekmeyi Canlı Yansıt' modunu kullanabilirsiniz.";
                    sw.Stop();
                    tracer.RecordStep(new FunctionStepRecord(
                        activeTrace, "Wbtoon.Infrastructure", nameof(BrowserProxyService), nameof(InspectPageAsync),
                        new { targetUri = targetUri.AbsoluteUri }, new { status }, new { safetyBlocked = true }, (int)sw.ElapsedMilliseconds));
                    if (ownsTrace) tracer.CompleteTrace(activeTrace, "Blocked", sw.ElapsedMilliseconds);
                    return new BrowserInspectResponseDto(
                        targetUri.AbsoluteUri, finalUri.AbsoluteUri, ExtractTitle(html) ?? finalUri.Host,
                        true, reason, BuildBlockedNoticeHtml(finalUri.AbsoluteUri, reason), [], []);
                }

                var title = ExtractTitle(html) ?? finalUri.Host;
                var images = ExtractImages(html, finalUri);
                var links = ExtractLinks(html, finalUri);
                var sanitized = SanitizeHtmlForSandbox(html, finalUri);

                sw.Stop();
                tracer.RecordStep(new FunctionStepRecord(
                    activeTrace, "Wbtoon.Infrastructure", nameof(BrowserProxyService), nameof(InspectPageAsync),
                    new { targetUri = targetUri.AbsoluteUri }, new { status }, new { imageCount = images.Count, linkCount = links.Count }, (int)sw.ElapsedMilliseconds));
                if (ownsTrace) tracer.CompleteTrace(activeTrace, "Success", sw.ElapsedMilliseconds);

                return new BrowserInspectResponseDto(
                    targetUri.AbsoluteUri, finalUri.AbsoluteUri, title, false, null, sanitized, images, links);
            }
            finally
            {
                resp?.Dispose();
            }
        }
        catch (Exception ex)
        {
            sw.Stop();
            tracer.RecordException(new ExceptionRecord(
                activeTrace, "Wbtoon.Infrastructure", nameof(BrowserProxyService), nameof(InspectPageAsync), ex, new { urlOrQuery }));
            if (ownsTrace) tracer.CompleteTrace(activeTrace, "Failed", sw.ElapsedMilliseconds);
            throw;
        }
    }

    public async Task<(byte[] Bytes, string ContentType)> FetchRemoteImageAsync(
        string imageUrl, string? refererUrl, CancellationToken ct = default)
    {
        if (!Uri.TryCreate(imageUrl?.Trim(), UriKind.Absolute, out var uri))
            throw new ArgumentException("Valid absolute image URL is required.", nameof(imageUrl));

        await ValidateSafePublicUriAsync(uri, dnsResolver, ct);

        var client = CreateBrowserClient();
        using var req = new HttpRequestMessage(HttpMethod.Get, uri);
        if (!string.IsNullOrWhiteSpace(refererUrl) && Uri.TryCreate(refererUrl, UriKind.Absolute, out var refUri))
            req.Headers.Referrer = refUri;

        using var resp = await client.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
        resp.EnsureSuccessStatusCode();
        var bytes = await ReadLimitedBytesAsync(resp.Content, MaxImageBytes, ct);
        var ctType = DetectImageContentType(bytes) ?? resp.Content.Headers.ContentType?.MediaType ?? "image/png";
        return (bytes, ctType);
    }

    public async Task<TranslatePagesResponseDto> TranslateRemoteImagesAsync(
        Guid userId, TranslateRemoteImagesRequestDto request, Guid? traceId = null, CancellationToken ct = default)
    {
        if (request.ImageUrls is null || request.ImageUrls.Count == 0)
            throw new ArgumentException("At least one image URL is required.", nameof(request));

        var ownsTrace = traceId is null || traceId == Guid.Empty;
        var activeTrace = ownsTrace ? tracer.StartTrace("BrowserProxy.TranslateRemoteImages", "browser", userId) : traceId!.Value;
        var sw = Stopwatch.StartNew();
        var streams = new List<Stream>();

        try
        {
            var urls = request.ImageUrls.Take(35).ToList();
            var downloaded = new (byte[] Bytes, string ContentType)[urls.Count];
            using (var gate = new SemaphoreSlim(8, 8))
            {
                var tasks = urls.Select(async (url, idx) =>
                {
                    await gate.WaitAsync(ct);
                    try
                    {
                        downloaded[idx] = await FetchRemoteImageAsync(url, request.PageUrl, ct);
                    }
                    finally
                    {
                        gate.Release();
                    }
                });
                await Task.WhenAll(tasks);
            }

            var inputs = new List<UploadedPageInput>(urls.Count);
            for (var i = 0; i < downloaded.Length; i++)
            {
                var (bytes, contentType) = downloaded[i];
                var ms = new MemoryStream(bytes, writable: false);
                streams.Add(ms);
                var ext = contentType.Contains("jpeg", StringComparison.OrdinalIgnoreCase) ? ".jpg"
                    : contentType.Contains("webp", StringComparison.OrdinalIgnoreCase) ? ".webp" : ".png";
                inputs.Add(new UploadedPageInput(i, $"captured_{i + 1:000}{ext}", contentType, ms));
            }

            var result = await translationService.TranslatePagesAsync(
                new TranslatePagesRequest(
                    userId,
                    string.IsNullOrWhiteSpace(request.SeriesTitle) ? "Webtoon Seri" : request.SeriesTitle.Trim(),
                    request.ChapterNumber,
                    request.SourceLang,
                    request.TargetLang,
                    request.Profile,
                    inputs,
                    request.JobId ?? Guid.NewGuid(),
                    activeTrace,
                    request.AppendToChapter,
                    request.PageIndexOffset),
                ct);

            sw.Stop();
            if (ownsTrace) tracer.CompleteTrace(activeTrace, "Success", sw.ElapsedMilliseconds);
            return result;
        }
        catch (Exception ex)
        {
            sw.Stop();
            tracer.RecordException(new ExceptionRecord(
                activeTrace, "Wbtoon.Infrastructure", nameof(BrowserProxyService), nameof(TranslateRemoteImagesAsync), ex,
                new { request.PageUrl, count = request.ImageUrls.Count }));
            if (ownsTrace) tracer.CompleteTrace(activeTrace, "Failed", sw.ElapsedMilliseconds);
            throw;
        }
        finally
        {
            foreach (var s in streams) await s.DisposeAsync();
        }
    }

    public async Task<IReadOnlyList<StripOverlayResultDto>> TranslateRemoteOverlaysAsync(
        Guid userId, TranslateRemoteImagesRequestDto request, Guid? traceId = null, CancellationToken ct = default)
    {
        if (request.ImageUrls is null || request.ImageUrls.Count == 0)
            throw new ArgumentException("At least one image URL is required.", nameof(request));

        var urls = request.ImageUrls.Take(10).ToList();
        var downloaded = new (byte[] Bytes, string ContentType)?[urls.Count];
        using (var dlGate = new SemaphoreSlim(6, 6))
        {
            await Task.WhenAll(urls.Select(async (url, idx) =>
            {
                await dlGate.WaitAsync(ct);
                try
                {
                    downloaded[idx] = await FetchRemoteImageAsync(url, request.PageUrl, ct);
                }
                catch (OperationCanceledException) when (ct.IsCancellationRequested)
                {
                    throw;
                }
                catch (Exception ex) when (ex is not UnauthorizedAccessException)
                {
                    // Isolate single-image download failures so neighboring panels still translate.
                    downloaded[idx] = null;
                }
                finally
                {
                    dlGate.Release();
                }
            }));
        }

        var results = new StripOverlayResultDto[urls.Count];
        for (var i = 0; i < urls.Count; i++)
        {
            var item = downloaded[i];
            if (item is null || item.Value.Bytes.Length == 0)
            {
                results[i] = new StripOverlayResultDto(urls[i], 0, 0, false, []);
                continue;
            }
            var b64 = Convert.ToBase64String(item.Value.Bytes);
            var live = await translationService.TranslateLiveScreenAsync(
                userId,
                new LiveScreenTranslateRequestDto(b64, request.SourceLang, request.TargetLang, request.SeriesTitle),
                traceId,
                ct);
            results[i] = new StripOverlayResultDto(urls[i], live.Width, live.Height, live.CacheHit, live.Layers);
        }

        return results;
    }

    private HttpClient CreateBrowserClient()
    {
        var client = httpClientFactory.CreateClient("WbtoonBrowserProxy");
        client.Timeout = TimeSpan.FromSeconds(25);
        client.DefaultRequestHeaders.TryAddWithoutValidation(
            "User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36");
        client.DefaultRequestHeaders.TryAddWithoutValidation("Accept", "text/html,application/xhtml+xml,image/*,*/*;q=0.8");
        return client;
    }

    public static async Task ValidateSafePublicUriAsync(
        Uri uri,
        Func<string, Task<IPAddress[]>>? dnsResolver = null,
        CancellationToken ct = default)
    {
        if (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps)
            throw new UnauthorizedAccessException($"Only HTTP/HTTPS URLs are permitted (got {uri.Scheme}).");

        var host = uri.DnsSafeHost.Trim().ToLowerInvariant();
        if (string.IsNullOrWhiteSpace(host) || host is "localhost" || host.EndsWith(".local", StringComparison.Ordinal))
            throw new UnauthorizedAccessException($"Blocked private/local hostname '{host}'.");

        if (IPAddress.TryParse(host, out var directIp))
        {
            if (IsPrivateOrReservedIp(directIp))
                throw new UnauthorizedAccessException($"Blocked private IP address '{directIp}'.");
            return;
        }

        var resolve = dnsResolver ?? (h => Dns.GetHostAddressesAsync(h, ct));
        var ips = await resolve(host);
        if (ips.Length == 0 || ips.Any(IsPrivateOrReservedIp))
            throw new UnauthorizedAccessException($"Blocked hostname '{host}' resolving to private/unavailable IP.");
    }

    private static bool IsPrivateOrReservedIp(IPAddress ip)
    {
        if (IPAddress.IsLoopback(ip) || ip.Equals(IPAddress.Any) || ip.Equals(IPAddress.IPv6Any)) return true;
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        var bytes = ip.GetAddressBytes();
        if (ip.AddressFamily == AddressFamily.InterNetwork)
        {
            return bytes[0] == 10
                || bytes[0] == 127
                || (bytes[0] == 172 && bytes[1] >= 16 && bytes[1] <= 31)
                || (bytes[0] == 192 && bytes[1] == 168)
                || (bytes[0] == 169 && bytes[1] == 254)
                || bytes[0] == 0;
        }
        return ip.IsIPv6LinkLocal || ip.IsIPv6SiteLocal || (bytes[0] & 0xFE) == 0xFC;
    }

    public static bool IsDefaultStartPage(string input) =>
        string.IsNullOrWhiteSpace(input)
        || input.Equals("https://www.google.com", StringComparison.OrdinalIgnoreCase)
        || input.Equals("https://www.google.com/", StringComparison.OrdinalIgnoreCase)
        || input.Equals("http://www.google.com", StringComparison.OrdinalIgnoreCase);

    public static Uri NormalizeAndUnwrapUrlOrSearch(string input)
    {
        var raw = (input ?? string.Empty).Trim();
        if (raw.StartsWith("//", StringComparison.Ordinal))
            raw = $"https:{raw}";

        if (Uri.TryCreate(raw, UriKind.Absolute, out var abs) && (abs.Scheme == "http" || abs.Scheme == "https"))
            return TryUnwrapRedirectUri(abs) ?? abs;

        if (!raw.Contains(' ') && raw.Contains('.'))
        {
            var guessed = new Uri($"https://{raw}");
            return TryUnwrapRedirectUri(guessed) ?? guessed;
        }

        return new Uri($"https://lite.duckduckgo.com/lite/?q={Uri.EscapeDataString(raw)}");
    }

    public static Uri? TryUnwrapRedirectUri(Uri uri)
    {
        var host = uri.DnsSafeHost.ToLowerInvariant();
        var isDdgWrapper = (host.Equals("duckduckgo.com", StringComparison.Ordinal)
                || host.EndsWith(".duckduckgo.com", StringComparison.Ordinal))
            && uri.AbsolutePath.StartsWith("/l/", StringComparison.OrdinalIgnoreCase);

        if (!isDdgWrapper || string.IsNullOrWhiteSpace(uri.Query))
            return null;

        var query = uri.Query.TrimStart('?');
        foreach (var part in query.Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            var idx = part.IndexOf('=');
            if (idx <= 0) continue;
            var key = part[..idx];
            if (!key.Equals("uddg", StringComparison.OrdinalIgnoreCase)) continue;

            var decoded = Uri.UnescapeDataString(part[(idx + 1)..].Replace('+', ' '));
            if (Uri.TryCreate(decoded, UriKind.Absolute, out var inner)
                && (inner.Scheme == Uri.UriSchemeHttp || inner.Scheme == Uri.UriSchemeHttps))
            {
                return inner;
            }
        }
        return null;
    }

    public static Uri? TryExtractMetaOrJsRedirect(string html, Uri baseUri)
    {
        var metaMatch = MetaRefreshRegex().Match(html);
        if (metaMatch.Success)
        {
            var target = WebUtility.HtmlDecode(metaMatch.Groups["url"].Value.Trim().Trim('\'', '"'));
            if (Uri.TryCreate(baseUri, target, out var absMeta)
                && (absMeta.Scheme == Uri.UriSchemeHttp || absMeta.Scheme == Uri.UriSchemeHttps))
            {
                return TryUnwrapRedirectUri(absMeta) ?? absMeta;
            }
        }

        var jsMatch = JsLocationRedirectRegex().Match(html);
        if (jsMatch.Success)
        {
            var target = WebUtility.HtmlDecode(jsMatch.Groups["url"].Value.Trim());
            if (Uri.TryCreate(baseUri, target, out var absJs)
                && (absJs.Scheme == Uri.UriSchemeHttp || absJs.Scheme == Uri.UriSchemeHttps))
            {
                return TryUnwrapRedirectUri(absJs) ?? absJs;
            }
        }

        return null;
    }

    public static bool ContainsChallengeSignature(string html)
    {
        var lower = (html ?? string.Empty).ToLowerInvariant();
        return ChallengeSignatures.Any(sig => lower.Contains(sig, StringComparison.Ordinal));
    }

    private static string? ExtractTitle(string html)
    {
        var m = TitleRegex().Match(html);
        return m.Success ? WebUtility.HtmlDecode(m.Groups[1].Value).Trim() : null;
    }

    private static List<BrowserImageCandidateDto> ExtractImages(string html, Uri baseUri)
    {
        var list = new List<BrowserImageCandidateDto>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (Match tag in ImgTagRegex().Matches(html))
        {
            var attrs = tag.Value;
            var rawSrc = GetAttr(attrs, "data-src") ?? GetAttr(attrs, "data-lazy-src") ?? GetAttr(attrs, "data-original") ?? GetAttr(attrs, "src");
            if (string.IsNullOrWhiteSpace(rawSrc) || rawSrc.StartsWith("data:", StringComparison.OrdinalIgnoreCase)) continue;
            if (!Uri.TryCreate(baseUri, WebUtility.HtmlDecode(rawSrc.Trim()), out var abs)) continue;
            if (abs.Scheme != "http" && abs.Scheme != "https") continue;
            var url = abs.AbsoluteUri;
            if (IgnoredImageHints.Any(h => url.Contains(h, StringComparison.OrdinalIgnoreCase))) continue;
            if (!seen.Add(url)) continue;

            list.Add(new BrowserImageCandidateDto(list.Count, url, GetAttr(attrs, "alt")));
            if (list.Count >= 60) break;
        }
        return list;
    }

    private static List<BrowserLinkCandidateDto> ExtractLinks(string html, Uri baseUri)
    {
        var list = new List<BrowserLinkCandidateDto>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (Match m in AnchorRegex().Matches(html))
        {
            var href = WebUtility.HtmlDecode(m.Groups["href"].Value.Trim());
            if (string.IsNullOrWhiteSpace(href) || href.StartsWith('#') || href.StartsWith("javascript:", StringComparison.OrdinalIgnoreCase)) continue;
            if (!Uri.TryCreate(baseUri, href, out var abs) || (abs.Scheme != "http" && abs.Scheme != "https")) continue;
            abs = TryUnwrapRedirectUri(abs) ?? abs;
            if (!seen.Add(abs.AbsoluteUri)) continue;

            var label = Regex.Replace(WebUtility.HtmlDecode(m.Groups["text"].Value), "<.*?>", "").Trim();
            if (string.IsNullOrWhiteSpace(label)) label = abs.Segments.LastOrDefault()?.Trim('/') ?? abs.Host;
            var isChapter = ChapterLinkRegex().IsMatch(abs.AbsoluteUri) || ChapterLinkRegex().IsMatch(label);
            list.Add(new BrowserLinkCandidateDto(label.Length > 60 ? label[..60] + "..." : label, abs.AbsoluteUri, isChapter));
            if (list.Count >= 80) break;
        }
        return [.. list.OrderByDescending(l => l.IsChapterLink)];
    }

    private static string SanitizeHtmlForSandbox(string html, Uri baseUri)
    {
        var cleaned = ScriptBlockRegex().Replace(html, string.Empty);
        cleaned = FrameBlockRegex().Replace(cleaned, string.Empty);
        cleaned = InlineEventRegex().Replace(cleaned, string.Empty);
        var injection = $"<base href=\"{WebUtility.HtmlEncode(baseUri.AbsoluteUri)}\">" +
            "<style>body{font-family:sans-serif;max-width:980px;margin:0 auto;padding:12px;}img{max-width:100%;height:auto;display:block;}</style>";
        var navBridge = "<script>document.addEventListener('click',function(e){var a=e.target.closest('a[href]');if(!a)return;e.preventDefault();window.parent.postMessage({type:'wbtoon-nav',url:a.href},'*');});</script>";
        return cleaned.Contains("<head", StringComparison.OrdinalIgnoreCase)
            ? HeadOpenRegex().Replace(cleaned, m => m.Value + injection, 1) + navBridge
            : $"<!doctype html><html><head>{injection}</head><body>{cleaned}{navBridge}</body></html>";
    }

    private static BrowserInspectResponseDto BuildStartHubResponse(string url)
    {
        var html = """
            <!doctype html><html><body style="background:#161513;color:#f0ece1;font-family:Consolas,monospace;padding:24px;margin:0;">
            <h2 style="color:#e04328;margin-top:0;">WBTOON GÖMÜLÜ WEB TARAYICI HAZIR</h2>
            <p>Yukarıdaki adres çubuğuna bir <strong>webtoon site/bölüm adresi</strong> (ör. <code>https://xkcd.com</code>) veya aranacak seri adını yazıp <strong>GİT</strong> butonuna bas.</p>
            <div style="border:2px solid #e6e0d4;padding:14px;background:#1f1e1b;margin-top:14px;">
              <strong>İpucu — Cloudflare Korumalı Siteler İçin:</strong><br/>
              Eğer ziyaret ettiğin site "Verify you are human / Cloudflare" koruması gösterirse otomasyon durur. Bu durumda üstteki <strong>[ Açık Sekmeyi Canlı Yansıt ]</strong> sekmesine geçip yan sekmede açık olan çizgi romanı doğrudan buraya yansıtarak yakalayabilirsin.
            </div></body></html>
            """;
        return new BrowserInspectResponseDto(url, url, "Wbtoon Gömülü Tarayıcı — Başlangıç", false, null, html, [], []);
    }

    private static string BuildBlockedNoticeHtml(string url, string reason) =>
        $"<!doctype html><html><body style=\"background:#1f1e1b;color:#f0ece1;font-family:sans-serif;padding:24px;\"><h3 style=\"color:#e04328;\">Güvenlik / Doğrulama Kapısı</h3><p>{WebUtility.HtmlEncode(reason)}</p><p>Hedef: <code>{WebUtility.HtmlEncode(url)}</code></p></body></html>";

    private static string? GetAttr(string tagHtml, string attrName)
    {
        var m = Regex.Match(tagHtml, $@"{attrName}\s*=\s*(?:""([^""]*)""|'([^']*)'|([^\s>]+))", RegexOptions.IgnoreCase);
        return m.Success ? (m.Groups[1].Success ? m.Groups[1].Value : m.Groups[2].Success ? m.Groups[2].Value : m.Groups[3].Value) : null;
    }

    private static async Task<string> ReadLimitedStringAsync(HttpContent content, int limit, CancellationToken ct) =>
        Encoding.UTF8.GetString(await ReadLimitedBytesAsync(content, limit, ct));

    private static async Task<byte[]> ReadLimitedBytesAsync(HttpContent content, int limit, CancellationToken ct)
    {
        await using var s = await content.ReadAsStreamAsync(ct);
        using var ms = new MemoryStream();
        var buf = new byte[16384];
        int read;
        while ((read = await s.ReadAsync(buf, ct)) > 0)
        {
            if (ms.Length + read > limit) throw new InvalidOperationException($"Remote payload exceeded {limit} bytes limit.");
            ms.Write(buf, 0, read);
        }
        return ms.ToArray();
    }

    private static string? DetectImageContentType(byte[] b)
    {
        if (b.Length >= 8 && b[0] == 0x89 && b[1] == 0x50 && b[2] == 0x4E && b[3] == 0x47) return "image/png";
        if (b.Length >= 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF) return "image/jpeg";
        if (b.Length >= 12 && b[0] == 0x52 && b[1] == 0x49 && b[8] == 0x57 && b[9] == 0x45) return "image/webp";
        return null;
    }

    [GeneratedRegex("<title[^>]*>(.*?)</title>", RegexOptions.IgnoreCase | RegexOptions.Singleline)]
    private static partial Regex TitleRegex();
    [GeneratedRegex("<img\\b[^>]*>", RegexOptions.IgnoreCase | RegexOptions.Singleline)]
    private static partial Regex ImgTagRegex();
    [GeneratedRegex("<a\\b[^>]*href\\s*=\\s*(?:\"(?<href>[^\"]*)\"|'(?<href>[^']*)')[^>]*>(?<text>.*?)</a>", RegexOptions.IgnoreCase | RegexOptions.Singleline)]
    private static partial Regex AnchorRegex();
    [GeneratedRegex("chapter|episode|bolum|bölüm|\\bch[-_ ]?\\d+", RegexOptions.IgnoreCase)]
    private static partial Regex ChapterLinkRegex();
    [GeneratedRegex("<script\\b[^>]*>.*?</script>", RegexOptions.IgnoreCase | RegexOptions.Singleline)]
    private static partial Regex ScriptBlockRegex();
    [GeneratedRegex("<(iframe|object|embed)\\b[^>]*>.*?</\\1>|<(iframe|object|embed)\\b[^>]*/>", RegexOptions.IgnoreCase | RegexOptions.Singleline)]
    private static partial Regex FrameBlockRegex();
    [GeneratedRegex("\\son\\w+\\s*=\\s*(?:\"[^\"]*\"|'[^']*'|[^\\s>]+)", RegexOptions.IgnoreCase)]
    private static partial Regex InlineEventRegex();
    [GeneratedRegex("<head\\b[^>]*>", RegexOptions.IgnoreCase)]
    private static partial Regex HeadOpenRegex();
    [GeneratedRegex("<meta[^>]+http-equiv\\s*=\\s*[\"']?refresh[\"']?[^>]+content\\s*=\\s*[\"'][^\"']*url\\s*=\\s*(?<url>[^\"';>\\s]+)", RegexOptions.IgnoreCase)]
    private static partial Regex MetaRefreshRegex();
    [GeneratedRegex("window\\.location(?:\\.href|\\.(?:replace|assign))?\\s*(?:=|\\()\\s*[\"'](?<url>https?://[^\"']+)[\"']", RegexOptions.IgnoreCase)]
    private static partial Regex JsLocationRedirectRegex();
}
