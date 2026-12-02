using System.Net;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Wbtoon.Application.Interfaces;
using Wbtoon.Domain.Enums;
using Wbtoon.Infrastructure.Services;

namespace Wbtoon.UnitTests;

public sealed class CdpBrowserSessionTests
{
    private static readonly string TinyPngBase64 =
        "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAADklEQVR42mP8z8DAwMAAAhEB/wV8s7wAAAAASUVORK5CYII=";

    [Fact]
    public async Task OpenOrNavigateAsync_BlocksSsrfLocalAndPrivateTargets()
    {
        var fakeDriver = new FakeCdpDriver();
        var (svc, _) = CreateService(fakeDriver, host =>
            Task.FromResult<IPAddress[]>(host.Contains("internal") ? [IPAddress.Parse("192.168.1.10")] : [IPAddress.Loopback]));

        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            svc.OpenOrNavigateAsync(IAiProviderSettingsService.DefaultUserId, new BrowserSessionOpenRequestDto("http://127.0.0.1:5301/health")));
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            svc.OpenOrNavigateAsync(IAiProviderSettingsService.DefaultUserId, new BrowserSessionOpenRequestDto("https://internal.local/comics")));
        Assert.Empty(fakeDriver.NavigatedUrls);
    }

    [Fact]
    public async Task OpenOrNavigateAsync_UnwrapsDuckDuckGoUrl_DispatchesInput_AndExtractsFullResStripsToTranslation()
    {
        var fakeDriver = new FakeCdpDriver();
        var (svc, fakeTranslator) = CreateService(fakeDriver, _ => Task.FromResult<IPAddress[]>([IPAddress.Parse("93.184.216.34")]));

        var state = await svc.OpenOrNavigateAsync(
            IAiProviderSettingsService.DefaultUserId,
            new BrowserSessionOpenRequestDto("https://duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fbrowse%2Fcomics&rut=x"));

        Assert.True(state.LiveEngineAvailable);
        Assert.Equal("https://example.com/browse/comics", fakeDriver.NavigatedUrls.Single());
        Assert.False(state.SafetyBlocked);
        Assert.Equal("ZmFrZWpwZWc=", state.FrameBase64Jpeg);
        Assert.Equal(2, state.Images.Count);

        var clicked = await svc.SendInputAsync(
            IAiProviderSettingsService.DefaultUserId,
            state.SessionId,
            new BrowserSessionInputDto("click", X: 320, Y: 410));
        Assert.Contains(fakeDriver.Inputs, i => i.Type == "click" && Math.Abs(i.X - 320) < 0.1);
        Assert.NotNull(clicked.FrameBase64Jpeg);

        var translated = await svc.TranslateSessionStripsAsync(
            IAiProviderSettingsService.DefaultUserId,
            state.SessionId,
            new TranslateBrowserSessionRequestDto("Test Series", 10, "en", "tr"));

        Assert.Equal("Completed", translated.Status);
        Assert.Equal(2, fakeTranslator.LastUploadedPageCount);
    }

    [Fact]
    public async Task CaptureDomStripsAsync_HaltsImmediatelyOnTurnstileChallenge()
    {
        var fakeDriver = new FakeCdpDriver { SimulateChallengeGate = true };
        var (svc, _) = CreateService(fakeDriver, _ => Task.FromResult<IPAddress[]>([IPAddress.Parse("93.184.216.34")]));

        var state = await svc.OpenOrNavigateAsync(
            IAiProviderSettingsService.DefaultUserId,
            new BrowserSessionOpenRequestDto("https://example.com/protected"));

        Assert.True(state.SafetyBlocked);
        Assert.Empty(state.Images);

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            svc.TranslateSessionStripsAsync(
                IAiProviderSettingsService.DefaultUserId,
                state.SessionId,
                new TranslateBrowserSessionRequestDto()));
    }

    private static (CdpBrowserSessionService Service, StubTranslationService Translator) CreateService(
        FakeCdpDriver driver,
        Func<string, Task<IPAddress[]>> dnsResolver)
    {
        var translator = new StubTranslationService();
        var services = new ServiceCollection();
        services.AddSingleton<IHttpClientFactory>(new NoopHttpFactory());
        services.AddSingleton<IPageTranslationService>(translator);
        services.AddSingleton<IDiagnosticTracer>(new NoopTracer());
        services.AddSingleton<IBrowserProxyService>(sp =>
            new BrowserProxyService(
                sp.GetRequiredService<IHttpClientFactory>(),
                sp.GetRequiredService<IPageTranslationService>(),
                sp.GetRequiredService<IDiagnosticTracer>(),
                dnsResolver));

        var sp = services.BuildServiceProvider();
        var svc = new CdpBrowserSessionService(
            sp.GetRequiredService<IServiceScopeFactory>(),
            new NoopFrameNotifier(),
            new NoopTracer(),
            new FakeCdpDriverFactory(driver),
            dnsResolver);
        return (svc, translator);
    }

    private sealed class FakeCdpDriverFactory(ICdpSessionDriver driver) : ICdpSessionDriverFactory
    {
        public bool IsBrowserBinaryAvailable() => true;
        public Task<ICdpSessionDriver> CreateAsync(string sessionId, int width, int height, CancellationToken ct = default)
            => Task.FromResult(driver);
    }

    private sealed class FakeCdpDriver : ICdpSessionDriver
    {
        public bool IsConnected => true;
        public string CurrentUrl { get; private set; } = "about:blank";
        public string? LatestFrameBase64 { get; private set; } = "ZmFrZWpwZWc=";
        public bool SimulateChallengeGate { get; set; }
        public List<string> NavigatedUrls { get; } = [];
        public List<BrowserSessionInputDto> Inputs { get; } = [];

        public event Action<string, string>? FrameReceived;

        public Task NavigateAsync(string url, CancellationToken ct = default)
        {
            CurrentUrl = url;
            NavigatedUrls.Add(url);
            FrameReceived?.Invoke(LatestFrameBase64!, url);
            return Task.CompletedTask;
        }

        public Task SetDocumentHtmlAsync(string html, CancellationToken ct = default) => Task.CompletedTask;
        public Task<string> CaptureScreenshotBase64Async(CancellationToken ct = default) => Task.FromResult(LatestFrameBase64!);

        public Task DispatchInputAsync(BrowserSessionInputDto input, CancellationToken ct = default)
        {
            Inputs.Add(input);
            return Task.CompletedTask;
        }

        public Task<JsonElement> EvaluateJsonAsync(string expression, bool awaitPromise = false, CancellationToken ct = default)
        {
            if (awaitPromise)
            {
                var extracted = JsonSerializer.SerializeToElement(new[]
                {
                    new { url = "https://cdn.example.com/01.png", contentType = "image/png", base64 = TinyPngBase64 },
                    new { url = "https://cdn.example.com/02.png", contentType = "image/png", base64 = TinyPngBase64 },
                });
                return Task.FromResult(extracted);
            }

            if (SimulateChallengeGate)
            {
                return Task.FromResult(JsonSerializer.SerializeToElement(new
                {
                    url = CurrentUrl,
                    title = "Just a moment...",
                    safetyBlocked = true,
                    safetyReason = "Cloudflare Turnstile detected.",
                    images = Array.Empty<object>(),
                    links = Array.Empty<object>(),
                }));
            }

            return Task.FromResult(JsonSerializer.SerializeToElement(new
            {
                url = CurrentUrl,
                title = "Example SPA Comics",
                safetyBlocked = false,
                safetyReason = (string?)null,
                images = new[]
                {
                    new { url = "https://cdn.example.com/01.png", alt = "Page 1" },
                    new { url = "https://cdn.example.com/02.png", alt = "Page 2" },
                },
                links = new[]
                {
                    new { url = "https://example.com/chapter-2", text = "Chapter 2", isChapterLink = true },
                },
            }));
        }

        public ValueTask DisposeAsync() => ValueTask.CompletedTask;
    }

    private sealed class NoopFrameNotifier : IBrowserSessionFrameNotifier
    {
        public Task NotifyFrameAsync(string sessionId, string base64Jpeg, string currentUrl, string title, bool safetyBlocked, string? safetyReason, CancellationToken ct = default)
            => Task.CompletedTask;
    }

    private sealed class StubTranslationService : IPageTranslationService
    {
        public int LastUploadedPageCount { get; private set; }

        public Task<TranslatePagesResponseDto> TranslatePagesAsync(TranslatePagesRequest request, CancellationToken ct = default)
        {
            LastUploadedPageCount = request.Pages.Count;
            var pages = request.Pages.Select(p =>
                new TranslatedPageResultDto(p.PageIndex, "sha", "raw/0.png", "tr/0.png", "[]", 2, 2)).ToList();
            return Task.FromResult(new TranslatePagesResponseDto(
                Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), false, "Completed", "fake", pages));
        }

        public Task<LiveScreenTranslateResponseDto> TranslateLiveScreenAsync(Guid userId, LiveScreenTranslateRequestDto request, Guid? traceId = null, CancellationToken ct = default) => throw new NotSupportedException();
        public Task<IReadOnlyList<ChapterSummaryDto>> GetChaptersAsync(Guid userId, CancellationToken ct = default) => throw new NotSupportedException();
        public Task<ChapterDetailDto?> GetChapterDetailAsync(Guid chapterId, CancellationToken ct = default) => throw new NotSupportedException();
    }

    private sealed class NoopHttpFactory : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new();
    }

    private sealed class NoopTracer : IDiagnosticTracer
    {
        public Guid StartTrace(string operationName, string clientPlatform, Guid? userId = null, string? correlationId = null) => Guid.NewGuid();
        public void CompleteTrace(Guid traceId, string finalStatus, long totalDurationMs) { }
        public void RecordStep(FunctionStepRecord step) { }
        public void RecordStageTelemetry(StageTelemetryRecord telemetry) { }
        public void RecordExternalApiCall(ExternalApiCallRecord apiCall) { }
        public void RecordException(ExceptionRecord exception) { }
    }
}
