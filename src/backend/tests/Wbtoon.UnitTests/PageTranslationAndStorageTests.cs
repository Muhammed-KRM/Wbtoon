using System.Net;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Wbtoon.Api.Controllers;
using Wbtoon.Application.Interfaces;
using Wbtoon.Domain.Entities;
using Wbtoon.Domain.Enums;
using Wbtoon.Infrastructure.AI;
using Wbtoon.Infrastructure.Services;
using Wbtoon.Infrastructure.Storage;

namespace Wbtoon.UnitTests;

public sealed class PageTranslationAndStorageTests
{
    private static readonly byte[] ValidPngHeader =
        [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52];

    [Fact]
    public async Task SafeLocalStorageProvider_SavesAndReadsStreamCleanly()
    {
        var tempRoot = Path.Combine(Path.GetTempPath(), "wbtoon-storage-test-" + Guid.NewGuid().ToString("N"));
        try
        {
            var provider = new SafeLocalStorageProvider(tempRoot);
            var payload = "wbtoon-sample-image-stream-bytes"u8.ToArray();
            await using var input = new MemoryStream(payload);

            var savedKey = await provider.SaveAsync("series/123/ch-1/raw_0.png", input, "image/png");
            Assert.Equal("series/123/ch-1/raw_0.png", savedKey);
            Assert.True(await provider.ExistsAsync(savedKey));

            await using var readStream = await provider.OpenReadAsync(savedKey);
            using var copy = new MemoryStream();
            await readStream.CopyToAsync(copy);
            Assert.Equal(payload, copy.ToArray());
        }
        finally
        {
            if (Directory.Exists(tempRoot)) Directory.Delete(tempRoot, recursive: true);
        }
    }

    [Theory]
    [InlineData("../../secret.txt")]
    [InlineData("sub/../../outside.txt")]
    [InlineData("../StorageEvil/leak.png")]
    [InlineData("/etc/passwd")]
    [InlineData("")]
    public async Task SafeLocalStorageProvider_ThrowsUnauthorizedAccessException_OnPathTraversal(string maliciousKey)
    {
        var tempRoot = Path.Combine(Path.GetTempPath(), "wbtoon-storage-sec-" + Guid.NewGuid().ToString("N"));
        try
        {
            var provider = new SafeLocalStorageProvider(tempRoot);
            await using var dummy = new MemoryStream([1, 2, 3]);

            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => provider.SaveAsync(maliciousKey, dummy, "application/octet-stream"));
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => provider.OpenReadAsync(maliciousKey));
            await Assert.ThrowsAsync<UnauthorizedAccessException>(() => provider.ExistsAsync(maliciousKey));
        }
        finally
        {
            if (Directory.Exists(tempRoot)) Directory.Delete(tempRoot, recursive: true);
        }
    }

    [Fact]
    public async Task PythonAiWorkerClient_UsesSnakeCaseJsonAndForwardsTelemetryToTracer()
    {
        var tracer = new SpyDiagnosticTracer();
        var capturedBodies = new Dictionary<string, string>();
        var capturedTraceHeaders = new List<string>();
        var traceId = Guid.NewGuid();

        var handler = new StubHttpMessageHandler(async (req, _) =>
        {
            capturedTraceHeaders.Add(req.Headers.GetValues("X-Trace-Id").Single());
            capturedBodies[req.RequestUri!.AbsolutePath] = await req.Content!.ReadAsStringAsync();

            var body = req.RequestUri.AbsolutePath == "/v1/analyze"
                ? BuildMockAnalyzeJson(traceId)
                : BuildMockRenderJson(traceId);

            return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
        });

        var client = new PythonAiWorkerClient(new StubHttpClientFactory(handler), tracer, "http://127.0.0.1:5305");
        var analyze = await client.AnalyzeAsync(traceId, ["ZmFrZQ=="], "ko", "yolo26+ctd", "paddleocr-vl-1.6");
        var blocks = analyze.GetTextBlocks();
        var render = await client.RenderAsync(
            traceId, ["ZmFrZQ=="], analyze.SliceMap,
            [new WorkerTranslatedBlockInput("blk-1", "Selam!", "안녕!", blocks[0].Polygon, blocks[0].Bbox,
                blocks[0].BubbleMaskBbox, true, [255, 255, 255], 1.2, 18.0, 0, 0, "ko")],
            "lama-manga");

        Assert.Contains("\"trace_id\"", capturedBodies["/v1/analyze"]);
        Assert.Contains("\"pages_base64\"", capturedBodies["/v1/analyze"]);
        Assert.Contains("\"detect_model\"", capturedBodies["/v1/analyze"]);
        Assert.Contains("\"ocr_model\"", capturedBodies["/v1/analyze"]);
        Assert.Contains("\"slice_map\"", capturedBodies["/v1/render"]);
        Assert.Contains("\"translated_blocks\"", capturedBodies["/v1/render"]);
        Assert.Contains("\"block_id\"", capturedBodies["/v1/render"]);
        Assert.Contains("\"inpaint_model\"", capturedBodies["/v1/render"]);
        Assert.All(capturedTraceHeaders, h => Assert.Equal(traceId.ToString("D"), h));

        Assert.Single(blocks);
        Assert.Single(render.GetRenderedPages());
        Assert.Equal(2, tracer.Steps.Count);
        Assert.All(tracer.Steps, s => Assert.Equal(traceId, s.TraceId));
        Assert.Equal("TextDetector", tracer.Steps[0].ClassName);
        Assert.Equal("TurkishTypesetter", tracer.Steps[1].ClassName);
        Assert.Equal(2, tracer.ExternalApiCalls.Count);
    }

    [Fact]
    public async Task PageTranslationService_ExecutesPipelineOnMiss_AndHitsCacheWithZeroLlmCallsOnRepeat()
    {
        var tempRoot = Path.Combine(Path.GetTempPath(), "wbtoon-svc-test-" + Guid.NewGuid().ToString("N"));
        try
        {
            var store = new InMemoryPageTranslationStore();
            var aiWorker = new FakeAiWorkerClient();
            var llmClient = new FakeLlmTranslationClient();
            var storage = new SafeLocalStorageProvider(tempRoot);
            var tracer = new SpyDiagnosticTracer();
            var notifier = new SpyPipelineProgressNotifier();

            var service = new PageTranslationService(store, aiWorker, llmClient, storage, tracer, notifier);
            var userId = Guid.NewGuid();
            var rawBytes = ValidPngHeader.Concat("page-0-pixel-data"u8.ToArray()).ToArray();

            await using var stream1 = new MemoryStream(rawBytes);
            var first = await service.TranslatePagesAsync(new TranslatePagesRequest(
                userId, "Solo Leveling", 1m, "ko", "tr", TranslationQualityProfile.StudioQuality,
                [new UploadedPageInput(0, "p0.png", "image/png", stream1)]));

            Assert.False(first.CacheHit);
            Assert.Equal("Completed", first.Status);
            Assert.Equal(1, aiWorker.AnalyzeCallCount);
            Assert.Equal(1, llmClient.CallCount);
            Assert.Equal(1, aiWorker.RenderCallCount);
            Assert.Single(first.Pages);
            Assert.NotNull(first.Pages[0].TranslatedStorageKey);
            Assert.True(await storage.ExistsAsync(first.Pages[0].RawStorageKey));
            Assert.True(await storage.ExistsAsync(first.Pages[0].TranslatedStorageKey!));
            Assert.Contains("Merhaba!", first.Pages[0].TextLayersJson);
            Assert.Equal(["Detecting/OCR:20", "Translating:55", "Inpainting/Typesetting:80", "Completed:100"], notifier.Events);
            Assert.Single(store.Caches);

            await using var stream2 = new MemoryStream(rawBytes);
            var second = await service.TranslatePagesAsync(new TranslatePagesRequest(
                userId, "Solo Leveling", 1m, "ko", "tr", TranslationQualityProfile.StudioQuality,
                [new UploadedPageInput(0, "p0.png", "image/png", stream2)]));

            Assert.True(second.CacheHit);
            Assert.Equal(1, aiWorker.AnalyzeCallCount);
            Assert.Equal(1, llmClient.CallCount);
            Assert.Equal(1, aiWorker.RenderCallCount);
            Assert.Equal(first.Pages[0].TranslatedStorageKey, second.Pages[0].TranslatedStorageKey);
            Assert.Contains(tracer.StageTelemetries, t => t.CacheHit && t.StageName == "CacheHit");

            var chapters = await service.GetChaptersAsync(userId);
            Assert.Single(chapters);
            var detail = await service.GetChapterDetailAsync(chapters[0].ChapterId);
            Assert.NotNull(detail);
            Assert.Single(detail!.Pages);
        }
        finally
        {
            if (Directory.Exists(tempRoot)) Directory.Delete(tempRoot, recursive: true);
        }
    }

    [Fact]
    public async Task TranslateController_RejectsInvalidMagicBytes_AndStreamsStoredFilesSafely()
    {
        var tempRoot = Path.Combine(Path.GetTempPath(), "wbtoon-ctrl-test-" + Guid.NewGuid().ToString("N"));
        try
        {
            var storage = new SafeLocalStorageProvider(tempRoot);
            var service = new PageTranslationService(
                new InMemoryPageTranslationStore(), new FakeAiWorkerClient(), new FakeLlmTranslationClient(), storage, new SpyDiagnosticTracer());

            var controller = new TranslateController(service, storage, new SpyDiagnosticTracer())
            {
                ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
            };

            await using var badStream = new MemoryStream("not-a-real-png"u8.ToArray());
            var badFormFile = new FormFile(badStream, 0, badStream.Length, "files", "fake.png");
            var badResult = await controller.TranslatePages([badFormFile]);
            Assert.IsType<BadRequestObjectResult>(badResult.Result);

            await using var pngStream = new MemoryStream(ValidPngHeader);
            var key = await storage.SaveAsync("series/demo/out.png", pngStream, "image/png");

            var forbidden = Assert.IsType<ObjectResult>(await controller.GetStorageFile("../../secret.txt"));
            Assert.Equal(StatusCodes.Status403Forbidden, forbidden.StatusCode);

            var fileResult = Assert.IsType<FileStreamResult>(await controller.GetStorageFile(key));
            Assert.Equal("image/png", fileResult.ContentType);
            await fileResult.FileStream.DisposeAsync();
        }
        finally
        {
            if (Directory.Exists(tempRoot)) Directory.Delete(tempRoot, recursive: true);
        }
    }

    private static string BuildMockAnalyzeJson(Guid traceId) => JsonSerializer.Serialize(new
    {
        trace_id = traceId.ToString("D"), normalized_width = 800, total_height = 1200, segments = Array.Empty<object>(),
        slice_map = new[] { new { segment_index = 0, source_page_index = 0, source_y_start = 0, source_y_end = 1200, segment_y_start = 0, segment_y_end = 1200, scale_factor = 1.0, original_width = 800, original_height = 1200 } },
        blocks = new[]
        {
            new { id = "blk-1", polygon = new[] { new { x = 10.0, y = 20.0 } }, bbox = new[] { 10, 20, 100, 40 }, bubble_mask_bbox = new[] { 8, 18, 104, 44 }, text = "안녕!", lang = "ko", confidence = 0.98, reading_order = 0, is_solid_bubble = true, bg_rgb = new[] { 255, 255, 255 }, bg_variance = 1.2, font_size_hint = 18.0, segment_index = 0 }
        },
        metrics = new[] { new { stage_name = "detect", duration_ms = 24.0, vram_used_mb = 512.0, items_processed = 1, execution_provider = "CUDAExecutionProvider" } },
        steps = new[] { new { step_id = "py-1", service_name = "Wbtoon.AiWorker", class_name = "TextDetector", method_name = "detect_blocks", input_summary = "segments=1", local_vars = new Dictionary<string, object?> { ["bubbleCount"] = 1 }, duration_ms = 24.5, vram_used_mb = 512.0, status = "Success", error_message = (string?)null, started_at_utc = DateTimeOffset.UtcNow } }
    });

    private static string BuildMockRenderJson(Guid traceId) => JsonSerializer.Serialize(new
    {
        trace_id = traceId.ToString("D"),
        pages = new[] { new { page_index = 0, width = 800, height = 1200, image_base64 = Convert.ToBase64String(ValidPngHeader), text_layers = new[] { new { block_id = "blk-1", bbox = new[] { 10, 20, 100, 40 }, source_text = "안녕!", translated_text = "Selam!", font_size = 16, text_color_hex = "#111111" } } } },
        metrics = new[] { new { stage_name = "render", duration_ms = 31.0, vram_used_mb = 640.0, items_processed = 1, execution_provider = "CUDAExecutionProvider" } },
        steps = new[] { new { step_id = "py-2", service_name = "Wbtoon.AiWorker", class_name = "TurkishTypesetter", method_name = "render_page", input_summary = "blocks=1", local_vars = new Dictionary<string, object?> { ["rendered"] = 1 }, duration_ms = 31.2, vram_used_mb = 640.0, status = "Success", error_message = (string?)null, started_at_utc = DateTimeOffset.UtcNow } }
    });

    private sealed class FakeAiWorkerClient : IAiWorkerClient
    {
        public int AnalyzeCallCount { get; private set; }
        public int RenderCallCount { get; private set; }

        public Task<AiWorkerAnalyzeResponse> AnalyzeAsync(
            Guid traceId, IReadOnlyList<string> pagesBase64, string sourceLang, string detectModel, string ocrModel, CancellationToken ct = default)
        {
            AnalyzeCallCount++;
            var slice = new WorkerSliceMapEntry(0, 0, 0, 1200, 0, 1200, 1.0, 800, 1200);
            var block = new WorkerTextBlock("b1", [new(10, 10), new(90, 10)], [10, 10, 80, 40], [8, 8, 84, 44], "안녕!", sourceLang, 0.99, 0, true, [255, 255, 255], 0.5, 16.0, 0);
            return Task.FromResult(new AiWorkerAnalyzeResponse(traceId.ToString("D"), null, 800, 1200, [new WorkerStitchedSegment(0, 800, 1200, 0, 1200, [slice])], [slice], [block], null, [new WorkerStageMetrics("detect+ocr", 12, 400, 1, "CPUExecutionProvider")], null, [], null));
        }

        public Task<AiWorkerRenderResponse> RenderAsync(
            Guid traceId, IReadOnlyList<string> pagesBase64, IReadOnlyList<WorkerSliceMapEntry> sliceMap,
            IReadOnlyList<WorkerTranslatedBlockInput> translatedBlocks, string inpaintModel, CancellationToken ct = default)
        {
            RenderCallCount++;
            var rendered = Enumerable.Range(0, pagesBase64.Count).Select(i => new WorkerRenderedPageDto(
                i, 800, 1200, Convert.ToBase64String(ValidPngHeader),
                [new WorkerTextLayerDto("b1", [10, 10, 80, 40], "안녕!", "Merhaba!", 16, "#111111")])).ToList();
            return Task.FromResult(new AiWorkerRenderResponse(traceId.ToString("D"), null, rendered, null, null, null, [new WorkerStageMetrics("render", 15, 500, rendered.Count, "CPUExecutionProvider")], null, [], null));
        }
    }

    private sealed class FakeLlmTranslationClient : ILlmTranslationClient
    {
        public int CallCount { get; private set; }
        public Task<LlmTranslationResult> TranslateBatchAsync(LlmTranslationRequest request, CancellationToken ct = default)
        {
            CallCount++;
            var translated = request.Blocks.Select(b => new TranslatedDialogueBlock(b.Id, "Merhaba!", 0.99)).ToList();
            return Task.FromResult(new LlmTranslationResult(translated, "antigravity", "gemini-3.8-flash-tiered", false, false, 40, 12, 25, "stop"));
        }
    }

    private sealed class InMemoryPageTranslationStore : IPageTranslationStore
    {
        public Dictionary<string, ImageHashCache> Caches { get; } = new(StringComparer.Ordinal);
        private readonly Dictionary<Guid, Series> _series = new();
        private readonly Dictionary<Guid, Chapter> _chapters = new();

        public Task<ImageHashCache?> GetCacheAsync(string cacheKey, CancellationToken ct) =>
            Task.FromResult(Caches.TryGetValue(cacheKey, out var item) ? item : null);

        public Task TouchCacheHitAsync(string cacheKey, DateTimeOffset hitAt, CancellationToken ct)
        {
            if (Caches.TryGetValue(cacheKey, out var item)) item.LastHitAt = hitAt;
            return Task.CompletedTask;
        }

        public Task UpsertCacheAsync(ImageHashCache entry, CancellationToken ct) { Caches[entry.CacheKey] = entry; return Task.CompletedTask; }

        public Task<Guid> EnsureUserAndSeriesAsync(Guid userId, string seriesTitle, string sourceLang, string targetLang, CancellationToken ct)
        {
            var existing = _series.Values.FirstOrDefault(s => s.UserId == userId && s.Title == seriesTitle);
            if (existing is not null) return Task.FromResult(existing.Id);
            var series = new Series { Id = Guid.NewGuid(), UserId = userId, Title = seriesTitle, SourceLang = sourceLang, TargetLang = targetLang };
            _series[series.Id] = series;
            return Task.FromResult(series.Id);
        }

        public Task<Guid> PersistCompletedChapterAsync(PersistChapterRecord record, CancellationToken ct)
        {
            var chapter = _chapters.Values.FirstOrDefault(c => c.SeriesId == record.SeriesId && c.ChapterNumber == record.ChapterNumber)
                ?? new Chapter { Id = record.ChapterId, SeriesId = record.SeriesId, ChapterNumber = record.ChapterNumber, Title = $"{record.SeriesTitle} - Ch. {record.ChapterNumber}", Series = _series[record.SeriesId] };
            chapter.Status = JobStatus.Completed;
            chapter.TotalPages = record.Pages.Count;
            chapter.Pages = record.Pages.Select(p => new ChapterPage { Id = Guid.NewGuid(), ChapterId = chapter.Id, PageIndex = p.PageIndex, Sha256 = p.Sha256, Width = p.Width, Height = p.Height, RawStorageKey = p.RawStorageKey, TranslatedStorageKey = p.TranslatedStorageKey, TextLayersJson = p.TextLayersJson }).ToList();
            _chapters[chapter.Id] = chapter;
            return Task.FromResult(chapter.Id);
        }

        public Task<IReadOnlyList<ChapterSummaryDto>> GetChaptersAsync(Guid userId, CancellationToken ct) =>
            Task.FromResult<IReadOnlyList<ChapterSummaryDto>>(_chapters.Values.Where(c => c.Series?.UserId == userId)
                .Select(c => new ChapterSummaryDto(c.Id, c.SeriesId, c.Series!.Title, c.ChapterNumber, c.Title, c.Series.SourceLang, c.Series.TargetLang, c.Status.ToString(), c.TotalPages, c.CreatedAt)).ToList());

        public Task<ChapterDetailDto?> GetChapterDetailAsync(Guid chapterId, CancellationToken ct) =>
            !_chapters.TryGetValue(chapterId, out var c) || c.Series is null
                ? Task.FromResult<ChapterDetailDto?>(null)
                : Task.FromResult<ChapterDetailDto?>(new ChapterDetailDto(c.Id, c.SeriesId, c.Series.Title, c.ChapterNumber, c.Title, c.Series.SourceLang, c.Series.TargetLang, c.Status.ToString(), c.TotalPages, c.CreatedAt,
                    c.Pages.OrderBy(p => p.PageIndex).Select(p => new TranslatedPageResultDto(p.PageIndex, p.Sha256, p.RawStorageKey, p.TranslatedStorageKey, p.TextLayersJson, p.Width, p.Height)).ToList()));
    }

    private sealed class StubHttpClientFactory(HttpMessageHandler handler) : IHttpClientFactory { public HttpClient CreateClient(string name) => new(handler, disposeHandler: false); }
    private sealed class StubHttpMessageHandler(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> responder) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) => responder(request, cancellationToken);
    }

    private sealed class SpyDiagnosticTracer : IDiagnosticTracer
    {
        public List<FunctionStepRecord> Steps { get; } = [];
        public List<StageTelemetryRecord> StageTelemetries { get; } = [];
        public List<ExternalApiCallRecord> ExternalApiCalls { get; } = [];
        public Guid StartTrace(string operationName, string clientPlatform = "api", Guid? userId = null, string? correlationId = null) => Guid.NewGuid();
        public void CompleteTrace(Guid traceId, string finalStatus, long totalDurationMs) { }
        public void RecordStep(FunctionStepRecord step) => Steps.Add(step);
        public void RecordStageTelemetry(StageTelemetryRecord telemetry) => StageTelemetries.Add(telemetry);
        public void RecordExternalApiCall(ExternalApiCallRecord apiCall) => ExternalApiCalls.Add(apiCall);
        public void RecordException(ExceptionRecord exception) { }
    }

    private sealed class SpyPipelineProgressNotifier : IPipelineProgressNotifier
    {
        public List<string> Events { get; } = [];
        public Task NotifyJobProgressAsync(Guid jobId, Guid? userId, string stage, int percent, string message, CancellationToken ct = default) { Events.Add($"{stage}:{percent}"); return Task.CompletedTask; }
    }
}
