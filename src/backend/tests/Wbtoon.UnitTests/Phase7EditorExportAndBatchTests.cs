using System.IO.Compression;
using System.Text;
using System.Text.Json;
using Wbtoon.Application.Interfaces;
using Wbtoon.Domain.Entities;
using Wbtoon.Domain.Enums;
using Wbtoon.Infrastructure.Services;

namespace Wbtoon.UnitTests;

public sealed class Phase7EditorExportAndBatchTests
{
    private static readonly byte[] TinyPngBytes = Convert.FromBase64String(
        "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAADklEQVR42mP8z8DAwMAAAhEB/wV8s7wAAAAASUVORK5CYII=");

    [Fact]
    public void ExportBuilders_ProduceValidCbzPdfAndLayeredPsd()
    {
        var cbz = ExportBuilders.BuildCbzBytes("Crazy Demon", 222m, "tr", [(0, TinyPngBytes, ".png")]);
        Assert.Equal((byte)'P', cbz[0]);
        Assert.Equal((byte)'K', cbz[1]);
        using (var ms = new MemoryStream(cbz))
        using (var zip = new ZipArchive(ms, ZipArchiveMode.Read))
        {
            Assert.NotNull(zip.GetEntry("001.png"));
            var infoEntry = zip.GetEntry("ComicInfo.xml");
            Assert.NotNull(infoEntry);
            using var sr = new StreamReader(infoEntry!.Open(), Encoding.UTF8);
            Assert.Contains("Crazy Demon", sr.ReadToEnd());
        }

        var rawFrame = ExportBuilders.DecodeImageToRgb24(TinyPngBytes, 2, 2);
        var pdf = ExportBuilders.BuildPdfBytes([rawFrame]);
        var pdfText = Encoding.ASCII.GetString(pdf);
        Assert.StartsWith("%PDF-1.4", pdfText);
        Assert.Contains("/Subtype /Image", pdfText);
        Assert.Contains("%%EOF", pdfText);

        var psd = ExportBuilders.BuildLayeredPsdBytes(rawFrame, rawFrame);
        Assert.Equal("8BPS", Encoding.ASCII.GetString(psd, 0, 4));
        var psdAscii = Encoding.ASCII.GetString(psd);
        Assert.Contains("Original Raw", psdAscii);
        Assert.Contains("Translated TR", psdAscii);
    }

    [Fact]
    public async Task ReRenderPageLayersAsync_PreservesRawPageAndUpdatesTranslatedStorageAndLayers()
    {
        var seriesId = Guid.NewGuid();
        var chapterId = Guid.NewGuid();
        var series = new Series { Id = seriesId, UserId = IAiProviderSettingsService.DefaultUserId, Title = "Mount Hua", StorageTarget = StorageTargetType.LocalFolder };
        var chapter = new Chapter
        {
            Id = chapterId,
            SeriesId = seriesId,
            Series = series,
            ChapterNumber = 10,
            Title = "Ch 10",
            TotalPages = 1,
            Pages =
            [
                new ChapterPage
                {
                    Id = Guid.NewGuid(),
                    ChapterId = chapterId,
                    PageIndex = 0,
                    Sha256 = "abc",
                    Width = 2,
                    Height = 2,
                    RawStorageKey = "series/raw0.png",
                    TranslatedStorageKey = "series/tr0.png",
                    TextLayersJson = "[]",
                }
            ]
        };

        var store = new InMemoryEditorStore(chapter);
        var storage = new InMemoryRouter(TinyPngBytes);
        var worker = new FakeRenderWorker();
        var tracer = new NoopTracer();
        var svc = new ChapterEditorExportService(store, worker, storage, tracer);

        var updated = await svc.ReRenderPageLayersAsync(
            IAiProviderSettingsService.DefaultUserId,
            chapterId,
            0,
            new ReRenderPageLayersRequestDto([
                new EditableTextLayerDto("b1", [0, 0, 40, 20], "Hello", "Yeni Çeviri!", 18, "#DC1E28", "scream_heavy", "black", false, "#FFFFFF", 2)
            ]));

        Assert.Equal("series/raw0.png", updated.RawStorageKey);
        Assert.NotEqual("series/tr0.png", updated.TranslatedStorageKey);
        var parsedLayers = JsonSerializer.Deserialize<List<WorkerTextLayerDto>>(updated.TextLayersJson!, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        Assert.NotNull(parsedLayers);
        Assert.Equal("Yeni Çeviri!", parsedLayers!.Single().TranslatedText);

        var exportedPsd = await svc.ExportChapterAsync(IAiProviderSettingsService.DefaultUserId, chapterId, "psd");
        Assert.Equal("8BPS", Encoding.ASCII.GetString(exportedPsd.Bytes, 0, 4));
    }

    [Fact]
    public async Task BatchLlmService_Builds50PercentDiscountJsonlPayload()
    {
        var svc = new BatchLlmService(new FakeSettings(), new NoopTracer());
        var result = await svc.SubmitBatchAsync(
            IAiProviderSettingsService.DefaultUserId,
            new SubmitBatchLlmRequestDto("gemini-4-argon-medium", [
                new BatchDialogueChapterItem(Guid.NewGuid(), "Mount Hua", 101, "tr", [new DialogueBlockInput("b1", "Attack!", "en")])
            ]));

        Assert.Equal(50, result.EstimatedDiscountPercent);
        Assert.Equal(1, result.RequestCount);
        Assert.Contains("/v1/chat/completions", result.JsonlPreview);
        Assert.Contains("Attack!", result.JsonlPreview);
    }

    private sealed class InMemoryEditorStore(Chapter chapter) : IChapterEditorStore
    {
        public Task<Chapter?> GetChapterWithPagesAsync(Guid chapterId, CancellationToken ct = default) =>
            Task.FromResult<Chapter?>(chapter.Id == chapterId ? chapter : null);
        public Task SaveChangesAsync(CancellationToken ct = default) => Task.CompletedTask;
    }

    private sealed class InMemoryRouter(byte[] initialPng) : IStorageRouter
    {
        private readonly Dictionary<string, byte[]> _files = new() { ["series/raw0.png"] = initialPng, ["series/tr0.png"] = initialPng };
        public async Task<string> SaveAsync(StorageTargetType target, string? folderRef, string relativeKey, Stream content, string contentType, CancellationToken ct = default)
        {
            using var ms = new MemoryStream();
            await content.CopyToAsync(ms, ct);
            _files[relativeKey] = ms.ToArray();
            return relativeKey;
        }
        public Task<Stream> OpenReadAsync(string storageKey, StorageTargetType? preferredTarget = null, CancellationToken ct = default) =>
            Task.FromResult<Stream>(new MemoryStream(_files[storageKey]));
        public Task<bool> ExistsAsync(string storageKey, StorageTargetType? preferredTarget = null, CancellationToken ct = default) =>
            Task.FromResult(_files.ContainsKey(storageKey));
    }

    private sealed class FakeRenderWorker : IAiWorkerClient
    {
        public Task<AiWorkerAnalyzeResponse> AnalyzeAsync(Guid traceId, IReadOnlyList<string> pagesBase64, string sourceLang, string detectModel, string ocrModel, CancellationToken ct = default) =>
            throw new NotSupportedException();

        public Task<AiWorkerRenderResponse> RenderAsync(
            Guid traceId, IReadOnlyList<string> pagesBase64, IReadOnlyList<WorkerSliceMapEntry> sliceMap,
            IReadOnlyList<WorkerTranslatedBlockInput> translatedBlocks, string inpaintModel, CancellationToken ct = default)
        {
            var layer = new WorkerTextLayerDto("b1", [0, 0, 40, 20], "Hello", translatedBlocks[0].TranslatedText, 18, "#DC1E28");
            return Task.FromResult(new AiWorkerRenderResponse(
                traceId.ToString(), null,
                [new WorkerRenderedPageDto(0, 2, 2, Convert.ToBase64String(TinyPngBytes), [layer])],
                null, null, null, [], null, [], null));
        }
    }

    private sealed class FakeSettings : IAiProviderSettingsService
    {
        public Task<AiProviderSettingsResponseDto> GetSettingsAsync(Guid userId, CancellationToken ct = default) =>
            throw new NotSupportedException();
        public Task<AiProviderSettingsResponseDto> UpdateSettingsAsync(Guid userId, UpdateAiProviderSettingsRequest request, CancellationToken ct = default) =>
            throw new NotSupportedException();
        public Task<ProviderModelsResponseDto> GetAvailableModelsAsync(Guid userId, string? provider, Guid? traceId = null, CancellationToken ct = default) =>
            throw new NotSupportedException();
        public Task<ProviderTestResultDto> TestConnectionAsync(Guid userId, ProviderTestRequestDto request, Guid? traceId = null, CancellationToken ct = default) =>
            throw new NotSupportedException();
        public Task<ResolvedStageRuntime> ResolveStageAsync(Guid userId, PipelineStageType stage, CancellationToken ct = default) =>
            Task.FromResult(new ResolvedStageRuntime(
                stage, "antigravity", "gemini-4-argon-medium", "http://127.0.0.1:8045/v1", "k",
                null, null, null, null, false, 0.2, 4096));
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
