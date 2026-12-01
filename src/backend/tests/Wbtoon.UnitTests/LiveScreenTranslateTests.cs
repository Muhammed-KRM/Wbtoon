using Wbtoon.Application.Interfaces;
using Wbtoon.Domain.Entities;
using Wbtoon.Infrastructure.Services;

namespace Wbtoon.UnitTests;

public sealed class LiveScreenTranslateTests
{
    private static readonly string TinyPngBase64 =
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

    [Fact]
    public async Task TranslateLiveScreenAsync_UsesLiveSpeedAndHitsSha256CacheOnSecondCall()
    {
        var store = new InMemoryLiveStore();
        var worker = new FakeLiveWorkerClient();
        var llm = new FakeLiveLlmClient();
        var tracer = new FakeLiveTracer();
        var storage = new FakeLiveStorage();
        var svc = new PageTranslationService(store, worker, llm, storage, tracer);

        var req = new LiveScreenTranslateRequestDto(TinyPngBase64, "ko", "tr", "OverlayTest", 12345);
        var first = await svc.TranslateLiveScreenAsync(IAiProviderSettingsService.DefaultUserId, req);
        Assert.False(first.CacheHit);
        Assert.Single(first.Layers);
        Assert.Equal("Merhaba!", first.Layers[0].TranslatedText);
        Assert.Equal(1, worker.AnalyzeCalls);

        var second = await svc.TranslateLiveScreenAsync(IAiProviderSettingsService.DefaultUserId, req);
        Assert.True(second.CacheHit);
        Assert.Equal(1, worker.AnalyzeCalls);
    }

    private sealed class InMemoryLiveStore : IPageTranslationStore
    {
        private readonly Dictionary<string, ImageHashCache> _cache = [];
        public Task<ImageHashCache?> GetCacheAsync(string cacheKey, CancellationToken ct) =>
            Task.FromResult(_cache.GetValueOrDefault(cacheKey));
        public Task TouchCacheHitAsync(string cacheKey, DateTimeOffset hitAt, CancellationToken ct) => Task.CompletedTask;
        public Task UpsertCacheAsync(ImageHashCache entry, CancellationToken ct) { _cache[entry.CacheKey] = entry; return Task.CompletedTask; }
        public Task<Guid> EnsureUserAndSeriesAsync(Guid userId, string seriesTitle, string sourceLang, string targetLang, CancellationToken ct) =>
            Task.FromResult(Guid.Parse("11111111-1111-1111-1111-111111111111"));
        public Task<Guid> PersistCompletedChapterAsync(PersistChapterRecord record, CancellationToken ct) => Task.FromResult(record.ChapterId);
        public Task<IReadOnlyList<ChapterSummaryDto>> GetChaptersAsync(Guid userId, CancellationToken ct) => Task.FromResult<IReadOnlyList<ChapterSummaryDto>>([]);
        public Task<ChapterDetailDto?> GetChapterDetailAsync(Guid chapterId, CancellationToken ct) => Task.FromResult<ChapterDetailDto?>(null);
    }

    private sealed class FakeLiveWorkerClient : IAiWorkerClient
    {
        public int AnalyzeCalls { get; private set; }
        public Task<AiWorkerAnalyzeResponse> AnalyzeAsync(
            Guid traceId, IReadOnlyList<string> pagesBase64, string sourceLang, string detectModel, string ocrModel, CancellationToken ct = default)
        {
            AnalyzeCalls++;
            var block = new WorkerTextBlock(
                "b1", [new WorkerPoint2D(0, 0), new WorkerPoint2D(100, 0), new WorkerPoint2D(100, 40), new WorkerPoint2D(0, 40)],
                [0, 0, 100, 40], null, "Hello!", "en", 0.99, 1, true, [255, 255, 255], 0.0, 16, 0);
            return Task.FromResult(new AiWorkerAnalyzeResponse(
                traceId.ToString(), null, 1, 1,
                [new WorkerStitchedSegment(0, 1, 1, 0, 1, [new WorkerSliceMapEntry(0, 0, 0, 1, 0, 1, 1.0, 1, 1)])],
                [new WorkerSliceMapEntry(0, 0, 0, 1, 0, 1, 1.0, 1, 1)],
                [block], null, [], null, [], null));
        }

        public Task<AiWorkerRenderResponse> RenderAsync(
            Guid traceId, IReadOnlyList<string> pagesBase64, IReadOnlyList<WorkerSliceMapEntry> sliceMap,
            IReadOnlyList<WorkerTranslatedBlockInput> translatedBlocks, string inpaintModel, CancellationToken ct = default)
        {
            var layer = new WorkerTextLayerDto("b1", [0, 0, 100, 40], "Hello!", translatedBlocks[0].TranslatedText, 16, "#111111");
            return Task.FromResult(new AiWorkerRenderResponse(
                traceId.ToString(), null, [new WorkerRenderedPageDto(0, 1, 1, TinyPngBase64, [layer])],
                null, null, null, [], null, [], null));
        }
    }

    private sealed class FakeLiveLlmClient : ILlmTranslationClient
    {
        public Task<LlmTranslationResult> TranslateBatchAsync(LlmTranslationRequest request, CancellationToken ct = default) =>
            Task.FromResult(new LlmTranslationResult(
                [new TranslatedDialogueBlock("b1", "Merhaba!")],
                "antigravity", "gemini-3.8-flash-tiered", false, false, 10, 5, 10, "stop"));
    }

    private sealed class FakeLiveStorage : IStorageProvider
    {
        public Task<string> SaveAsync(string relativeKey, Stream content, string contentType, CancellationToken ct = default) =>
            Task.FromResult(relativeKey);
        public Task<Stream> OpenReadAsync(string relativeKey, CancellationToken ct = default) =>
            Task.FromResult<Stream>(new MemoryStream());
        public Task<bool> ExistsAsync(string relativeKey, CancellationToken ct = default) => Task.FromResult(true);
    }

    private sealed class FakeLiveTracer : IDiagnosticTracer
    {
        public Guid StartTrace(string operationName, string clientPlatform, Guid? userId = null, string? correlationId = null) => Guid.NewGuid();
        public void CompleteTrace(Guid traceId, string finalStatus, long totalDurationMs) { }
        public void RecordStep(FunctionStepRecord step) { }
        public void RecordStageTelemetry(StageTelemetryRecord telemetry) { }
        public void RecordExternalApiCall(ExternalApiCallRecord apiCall) { }
        public void RecordException(ExceptionRecord exception) { }
    }
}
