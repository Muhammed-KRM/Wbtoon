using System.Net;
using System.Text;
using Wbtoon.Application.Interfaces;
using Wbtoon.Domain.Enums;
using Wbtoon.Infrastructure.Services;

namespace Wbtoon.UnitTests;

public sealed class BrowserProxyServiceTests
{
    private static readonly byte[] TinyPngBytes = Convert.FromBase64String(
        "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAADklEQVR42mP8z8DAwMAAAhEB/wV8s7wAAAAASUVORK5CYII=");

    [Fact]
    public async Task InspectPageAsync_BlocksLocalhostAndPrivateIps_PreventingSsrf()
    {
        var svc = new BrowserProxyService(
            new FakeHttpFactory(_ => new HttpResponseMessage(HttpStatusCode.OK)),
            new FakePageTranslator(),
            new NoopBrowserTracer(),
            _ => Task.FromResult<IPAddress[]>([IPAddress.Loopback]));

        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            svc.InspectPageAsync(IAiProviderSettingsService.DefaultUserId, "http://127.0.0.1:5301/health"));
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            svc.InspectPageAsync(IAiProviderSettingsService.DefaultUserId, "http://169.254.169.254/latest/meta-data"));
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            svc.InspectPageAsync(IAiProviderSettingsService.DefaultUserId, "https://internal.example.com/secret"));
    }

    [Fact]
    public async Task InspectPageAsync_HaltsCleanlyOnCloudflareTurnstileOrCaptcha()
    {
        var html = "<html><head><title>Just a moment...</title></head><body><div class=\"cf-turnstile\">Verify you are human</div></body></html>";
        var svc = new BrowserProxyService(
            new FakeHttpFactory(_ => new HttpResponseMessage(HttpStatusCode.Forbidden)
            {
                Content = new StringContent(html, Encoding.UTF8, "text/html")
            }),
            new FakePageTranslator(),
            new NoopBrowserTracer(),
            _ => Task.FromResult<IPAddress[]>([IPAddress.Parse("93.184.216.34")]));

        var res = await svc.InspectPageAsync(IAiProviderSettingsService.DefaultUserId, "https://example.com/comic/ch-222");
        Assert.True(res.SafetyBlocked);
        Assert.Empty(res.Images);
        Assert.Contains("doğrulama", res.SafetyReason!, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task InspectPageAsync_ExtractsLazyLoadedComicStripsAndChapterLinks()
    {
        var html = """
            <html><head><title>Crazy Demon Ch 222</title></head><body>
            <a href="/comics/crazy/chapter-223">Sonraki Bölüm 223</a>
            <a href="/about">Hakkında</a>
            <img data-src="https://cdn.example.com/ch222/01.png" alt="Sayfa 1" />
            <img src="/assets/logo.png" alt="Site Logo" />
            <img src="https://cdn.example.com/ch222/02.jpg" alt="Sayfa 2" />
            <script>alert('xss')</script>
            </body></html>
            """;

        var svc = new BrowserProxyService(
            new FakeHttpFactory(_ => new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(html, Encoding.UTF8, "text/html")
            }),
            new FakePageTranslator(),
            new NoopBrowserTracer(),
            _ => Task.FromResult<IPAddress[]>([IPAddress.Parse("93.184.216.34")]));

        var res = await svc.InspectPageAsync(IAiProviderSettingsService.DefaultUserId, "https://example.com/comics/crazy/chapter-222");
        Assert.False(res.SafetyBlocked);
        Assert.Equal(2, res.Images.Count);
        Assert.Equal("https://cdn.example.com/ch222/01.png", res.Images[0].Url);
        Assert.Equal("https://cdn.example.com/ch222/02.jpg", res.Images[1].Url);
        Assert.True(res.Links[0].IsChapterLink);
        Assert.DoesNotContain("alert('xss')", res.SanitizedHtml);
    }

    [Fact]
    public async Task TranslateRemoteImagesAsync_DownloadsValidImagesAndInvokesTranslationPipeline()
    {
        var svc = new BrowserProxyService(
            new FakeHttpFactory(_ => new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new ByteArrayContent(TinyPngBytes)
            }),
            new FakePageTranslator(),
            new NoopBrowserTracer(),
            _ => Task.FromResult<IPAddress[]>([IPAddress.Parse("93.184.216.34")]));

        var translated = await svc.TranslateRemoteImagesAsync(
            IAiProviderSettingsService.DefaultUserId,
            new TranslateRemoteImagesRequestDto(
                "https://example.com/ch/1",
                ["https://cdn.example.com/01.png", "https://cdn.example.com/02.png"],
                "Crazy Demon", 222, "en", "tr", TranslationQualityProfile.StudioQuality));

        Assert.Equal("Completed", translated.Status);
        Assert.Equal(2, translated.Pages.Count);
    }

    private sealed class FakeHttpFactory(Func<HttpRequestMessage, HttpResponseMessage> responder) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(new StubHandler(responder));
    }

    private sealed class StubHandler(Func<HttpRequestMessage, HttpResponseMessage> responder) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            var resp = responder(request);
            resp.RequestMessage = request;
            return Task.FromResult(resp);
        }
    }

    private sealed class FakePageTranslator : IPageTranslationService
    {
        public Task<TranslatePagesResponseDto> TranslatePagesAsync(TranslatePagesRequest request, CancellationToken ct = default)
        {
            var pages = request.Pages.Select(p =>
                new TranslatedPageResultDto(p.PageIndex, "sha", "raw/0.png", "tr/0.png", "[]", 2, 2)).ToList();
            return Task.FromResult(new TranslatePagesResponseDto(
                Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), false, "Completed", "fake", pages));
        }

        public Task<LiveScreenTranslateResponseDto> TranslateLiveScreenAsync(Guid userId, LiveScreenTranslateRequestDto request, Guid? traceId = null, CancellationToken ct = default) =>
            throw new NotSupportedException();
        public Task<IReadOnlyList<ChapterSummaryDto>> GetChaptersAsync(Guid userId, CancellationToken ct = default) =>
            throw new NotSupportedException();
        public Task<ChapterDetailDto?> GetChapterDetailAsync(Guid chapterId, CancellationToken ct = default) =>
            throw new NotSupportedException();
    }

    private sealed class NoopBrowserTracer : IDiagnosticTracer
    {
        public Guid StartTrace(string operationName, string clientPlatform, Guid? userId = null, string? correlationId = null) => Guid.NewGuid();
        public void CompleteTrace(Guid traceId, string finalStatus, long totalDurationMs) { }
        public void RecordStep(FunctionStepRecord step) { }
        public void RecordStageTelemetry(StageTelemetryRecord telemetry) { }
        public void RecordExternalApiCall(ExternalApiCallRecord apiCall) { }
        public void RecordException(ExceptionRecord exception) { }
    }
}
