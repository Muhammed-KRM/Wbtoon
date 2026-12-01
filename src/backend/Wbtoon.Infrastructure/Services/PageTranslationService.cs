using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Wbtoon.Application.Interfaces;
using Wbtoon.Domain.Entities;
using Wbtoon.Domain.Enums;
using Wbtoon.Infrastructure.Messaging;
using Wbtoon.Infrastructure.Persistence;

namespace Wbtoon.Infrastructure.Services;

public sealed class PageTranslationService : IPageTranslationService
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private readonly IPageTranslationStore _store;
    private readonly IAiWorkerClient _aiWorker;
    private readonly ILlmTranslationClient _llmClient;
    private readonly IStorageProvider _storage;
    private readonly IDiagnosticTracer _tracer;
    private readonly IPipelineProgressNotifier _notifier;
    private readonly IAiProviderSettingsService? _settingsService;

    [ActivatorUtilitiesConstructor]
    public PageTranslationService(
        AppDbContext db,
        IAiWorkerClient aiWorker,
        ILlmTranslationClient llmClient,
        IStorageProvider storage,
        IDiagnosticTracer tracer,
        IPipelineProgressNotifier? notifier = null,
        IAiProviderSettingsService? settingsService = null)
        : this(new EfPageTranslationStore(db), aiWorker, llmClient, storage, tracer, notifier, settingsService)
    {
    }

    public PageTranslationService(
        IPageTranslationStore store,
        IAiWorkerClient aiWorker,
        ILlmTranslationClient llmClient,
        IStorageProvider storage,
        IDiagnosticTracer tracer,
        IPipelineProgressNotifier? notifier = null,
        IAiProviderSettingsService? settingsService = null)
    {
        _store = store;
        _aiWorker = aiWorker;
        _llmClient = llmClient;
        _storage = storage;
        _tracer = tracer;
        _notifier = notifier ?? NullPipelineProgressNotifier.Instance;
        _settingsService = settingsService;
    }

    public async Task<TranslatePagesResponseDto> TranslatePagesAsync(TranslatePagesRequest request, CancellationToken ct = default)
    {
        if (request.Pages is null || request.Pages.Count == 0)
            throw new ArgumentException("At least one page is required.", nameof(request));

        var orderedPages = request.Pages.OrderBy(p => p.PageIndex).ToList();
        var ownsTrace = request.TraceId is null || request.TraceId == Guid.Empty;
        var traceId = ownsTrace ? _tracer.StartTrace("PageTranslation.TranslatePages", "api", request.UserId) : request.TraceId!.Value;
        var jobId = request.JobId is { } j && j != Guid.Empty ? j : Guid.NewGuid();
        var sw = Stopwatch.StartNew();

        try
        {
            var pageHashes = await ComputePageHashesAsync(orderedPages, ct);
            var chapterSha256 = ComputeCombinedSha256(pageHashes);
            var cacheKey = BuildCacheKey(chapterSha256, request.SourceLang, request.TargetLang, request.Profile);

            var cached = await _store.GetCacheAsync(cacheKey, ct);
            if (cached is not null)
                return await HandleCacheHitAsync(request, cached, traceId, jobId, sw, ct);

            return await HandleCacheMissAsync(request, orderedPages, pageHashes, chapterSha256, cacheKey, traceId, jobId, sw, ct);
        }
        catch (Exception ex)
        {
            sw.Stop();
            await _notifier.NotifyJobProgressAsync(jobId, request.UserId, "Failed", 0, "Translation failed.", CancellationToken.None);
            _tracer.RecordException(new ExceptionRecord(
                traceId, "Wbtoon.Infrastructure", nameof(PageTranslationService), nameof(TranslatePagesAsync),
                ex, new { jobId, pageCount = orderedPages.Count }));
            if (ownsTrace) _tracer.CompleteTrace(traceId, "Failed", sw.ElapsedMilliseconds);
            throw;
        }
    }

    public Task<IReadOnlyList<ChapterSummaryDto>> GetChaptersAsync(Guid userId, CancellationToken ct = default) =>
        _store.GetChaptersAsync(userId, ct);

    public Task<ChapterDetailDto?> GetChapterDetailAsync(Guid chapterId, CancellationToken ct = default) =>
        _store.GetChapterDetailAsync(chapterId, ct);

    private async Task<TranslatePagesResponseDto> HandleCacheHitAsync(
        TranslatePagesRequest request, ImageHashCache cached, Guid traceId, Guid jobId, Stopwatch sw, CancellationToken ct)
    {
        await _store.TouchCacheHitAsync(cached.CacheKey, DateTimeOffset.UtcNow, ct);
        var payload = JsonSerializer.Deserialize<CachedChapterPayload>(cached.TranslatedBlocksJson, JsonOptions);
        var pages = payload?.Pages ?? [];
        var seriesId = await _store.EnsureUserAndSeriesAsync(request.UserId, request.SeriesTitle, request.SourceLang, request.TargetLang, ct);
        var chapterId = await _store.PersistCompletedChapterAsync(new PersistChapterRecord(
            request.UserId, seriesId, Guid.NewGuid(), jobId, traceId, request.ChapterNumber,
            request.SeriesTitle, request.SourceLang, request.TargetLang, request.Profile, payload?.ModelUsed ?? "ImageHashCache", pages), ct);

        sw.Stop();
        _tracer.RecordStageTelemetry(new StageTelemetryRecord(
            traceId, jobId, 0, "CacheHit", "ImageHashCache", payload?.BubbleCount ?? 0, true, 0, 0, (int)sw.ElapsedMilliseconds));
        _tracer.RecordStep(new FunctionStepRecord(
            traceId, "Wbtoon.Infrastructure", nameof(PageTranslationService), nameof(TranslatePagesAsync),
            new { request.SeriesTitle, request.ChapterNumber, request.Profile, pageCount = request.Pages.Count },
            new { cacheHit = true, cacheKey = cached.CacheKey }, new { chapterId, pageCount = pages.Count }, (int)sw.ElapsedMilliseconds));
        await _notifier.NotifyJobProgressAsync(jobId, request.UserId, "Completed", 100, "Loaded translated pages from SHA-256 cache.", ct);
        if (request.TraceId is null || request.TraceId == Guid.Empty) _tracer.CompleteTrace(traceId, "Success", sw.ElapsedMilliseconds);

        return new TranslatePagesResponseDto(jobId, traceId, seriesId, chapterId, CacheHit: true, "Completed", payload?.ModelUsed, pages);
    }

    private async Task<TranslatePagesResponseDto> HandleCacheMissAsync(
        TranslatePagesRequest request, List<UploadedPageInput> orderedPages, List<string> pageHashes,
        string chapterSha256, string cacheKey, Guid traceId, Guid jobId, Stopwatch sw, CancellationToken ct)
    {
        var (detectModel, ocrModel, inpaintModel) = await ResolveVisionModelsAsync(request.UserId, ct);
        var pagesBase64 = await EncodePagesBase64Async(orderedPages, ct);

        await _notifier.NotifyJobProgressAsync(jobId, request.UserId, "Detecting/OCR", 20, "Running bubble detection and OCR...", ct);
        var analyzeResult = await _aiWorker.AnalyzeAsync(traceId, pagesBase64, request.SourceLang, detectModel, ocrModel, ct);
        var detectedBlocks = analyzeResult.GetTextBlocks();
        _tracer.RecordStageTelemetry(new StageTelemetryRecord(
            traceId, jobId, 0, "DetectAndOcr", $"{detectModel}+{ocrModel}", detectedBlocks.Count, false, 0, 0,
            (int)Math.Round(analyzeResult.GetStageMetrics().Sum(m => m.DurationMs))));

        await _notifier.NotifyJobProgressAsync(jobId, request.UserId, "Translating", 55, "Translating detected dialogue blocks...", ct);
        var llmStage = request.Profile == TranslationQualityProfile.LiveSpeed ? PipelineStageType.LiveLlm : PipelineStageType.StudioLlm;
        var orderedBlocks = detectedBlocks.Where(b => !string.IsNullOrWhiteSpace(b.Text)).OrderBy(b => b.ReadingOrder).ToList();
        var llmResult = orderedBlocks.Count > 0
            ? await _llmClient.TranslateBatchAsync(new LlmTranslationRequest(
                request.UserId, traceId, llmStage,
                orderedBlocks.Select(b => new DialogueBlockInput(
                    b.Id, b.Text, string.IsNullOrWhiteSpace(b.Lang) || b.Lang == "unknown" ? request.SourceLang : b.Lang)).ToList(),
                request.TargetLang), ct)
            : new LlmTranslationResult([], string.Empty, string.Empty, false, false, 0, 0, 0, "stop");

        _tracer.RecordStageTelemetry(new StageTelemetryRecord(
            traceId, jobId, 0, "Translating", llmResult.ModelUsed, orderedBlocks.Count, false, llmResult.TokensIn, llmResult.TokensOut, llmResult.LatencyMs));

        var translatedLookup = llmResult.Blocks.ToDictionary(b => b.Id, b => b.TranslatedText, StringComparer.Ordinal);
        var renderInputs = detectedBlocks.Select(b => new WorkerTranslatedBlockInput(
            b.Id, translatedLookup.TryGetValue(b.Id, out var tr) ? tr : b.Text, b.Text, b.Polygon, b.Bbox, b.BubbleMaskBbox,
            b.IsSolidBubble, b.BgRgb, b.BgVariance, b.FontSizeHint, b.SegmentIndex, b.ReadingOrder, b.Lang)).ToList();

        await _notifier.NotifyJobProgressAsync(jobId, request.UserId, "Inpainting/Typesetting", 80, "Inpainting bubbles and typesetting translated text...", ct);
        var renderResult = await _aiWorker.RenderAsync(traceId, pagesBase64, analyzeResult.SliceMap, renderInputs, inpaintModel, ct);
        _tracer.RecordStageTelemetry(new StageTelemetryRecord(
            traceId, jobId, 0, "InpaintingAndTypesetting", inpaintModel, renderInputs.Count, false, 0, 0,
            (int)Math.Round(renderResult.GetStageMetrics().Sum(m => m.DurationMs))));

        var seriesId = await _store.EnsureUserAndSeriesAsync(request.UserId, request.SeriesTitle, request.SourceLang, request.TargetLang, ct);
        var pageResults = await SavePagesToStorageAsync(
            orderedPages, pageHashes, seriesId, request.ChapterNumber, jobId, analyzeResult.SliceMap, renderInputs, renderResult, ct);
        var chapterId = await _store.PersistCompletedChapterAsync(new PersistChapterRecord(
            request.UserId, seriesId, Guid.NewGuid(), jobId, traceId, request.ChapterNumber,
            request.SeriesTitle, request.SourceLang, request.TargetLang, request.Profile, llmResult.ModelUsed, pageResults), ct);

        await _store.UpsertCacheAsync(new ImageHashCache
        {
            CacheKey = cacheKey,
            Sha256 = chapterSha256,
            SourceLang = request.SourceLang,
            TargetLang = request.TargetLang,
            DetectedBlocksJson = JsonSerializer.Serialize(detectedBlocks, JsonOptions),
            TranslatedBlocksJson = JsonSerializer.Serialize(new CachedChapterPayload(llmResult.ModelUsed, renderInputs.Count, pageResults), JsonOptions),
            RenderedStorageKey = pageResults.Count == 1 ? pageResults[0].TranslatedStorageKey : JsonSerializer.Serialize(pageResults.Select(p => p.TranslatedStorageKey), JsonOptions),
            LastHitAt = DateTimeOffset.UtcNow
        }, ct);

        sw.Stop();
        _tracer.RecordStep(new FunctionStepRecord(
            traceId, "Wbtoon.Infrastructure", nameof(PageTranslationService), nameof(TranslatePagesAsync),
            new { request.SeriesTitle, request.ChapterNumber, request.Profile, pageCount = orderedPages.Count },
            new { cacheHit = false, bubbleCount = detectedBlocks.Count, llmResult.ModelUsed },
            new { chapterId, pageCount = pageResults.Count }, (int)sw.ElapsedMilliseconds));
        await _notifier.NotifyJobProgressAsync(jobId, request.UserId, "Completed", 100, "Chapter translation completed.", ct);
        if (request.TraceId is null || request.TraceId == Guid.Empty) _tracer.CompleteTrace(traceId, "Success", sw.ElapsedMilliseconds);

        return new TranslatePagesResponseDto(jobId, traceId, seriesId, chapterId, CacheHit: false, "Completed", llmResult.ModelUsed, pageResults);
    }

    private async Task<List<TranslatedPageResultDto>> SavePagesToStorageAsync(
        List<UploadedPageInput> orderedPages, List<string> pageHashes, Guid seriesId, decimal chapterNumber,
        Guid jobId, IReadOnlyList<WorkerSliceMapEntry> sliceMap, List<WorkerTranslatedBlockInput> blocks,
        AiWorkerRenderResponse renderResult, CancellationToken ct)
    {
        var renderedPagesByIdx = renderResult.Pages?.ToDictionary(p => p.PageIndex) ?? [];
        var renderedBase64 = renderResult.GetRenderedPages();
        var results = new List<TranslatedPageResultDto>(orderedPages.Count);
        for (var i = 0; i < orderedPages.Count; i++)
        {
            var page = orderedPages[i];
            var ext = Path.GetExtension(page.FileName);
            if (string.IsNullOrWhiteSpace(ext)) ext = ".png";
            var rawKey = $"series/{seriesId:N}/ch-{chapterNumber}/{jobId:N}/raw_{page.PageIndex}{ext.ToLowerInvariant()}";

            if (page.Content.CanSeek) page.Content.Position = 0;
            var savedRawKey = await _storage.SaveAsync(rawKey, page.Content, page.ContentType, ct);

            renderedPagesByIdx.TryGetValue(page.PageIndex, out var renderedDto);
            var imgBase64 = renderedDto?.ImageBase64 ?? (i < renderedBase64.Count ? renderedBase64[i] : null);
            string? savedTranslatedKey = null;
            if (!string.IsNullOrWhiteSpace(imgBase64))
            {
                var translatedBytes = DecodeBase64Image(imgBase64);
                await using var translatedStream = new MemoryStream(translatedBytes, writable: false);
                var translatedKey = $"series/{seriesId:N}/ch-{chapterNumber}/{jobId:N}/translated_{page.PageIndex}.png";
                savedTranslatedKey = await _storage.SaveAsync(translatedKey, translatedStream, "image/png", ct);
            }

            var sliceMeta = sliceMap.FirstOrDefault(s => s.SourcePageIndex == page.PageIndex);
            var layersJson = renderedDto?.TextLayers is { Count: > 0 }
                ? JsonSerializer.Serialize(renderedDto.TextLayers, JsonOptions)
                : JsonSerializer.Serialize(blocks.Where(b => ResolveBlockPageIndex(b, sliceMap) == page.PageIndex).ToList(), JsonOptions);

            results.Add(new TranslatedPageResultDto(
                page.PageIndex, pageHashes[i], savedRawKey, savedTranslatedKey, layersJson,
                renderedDto?.Width ?? sliceMeta?.OriginalWidth ?? 0,
                renderedDto?.Height ?? sliceMeta?.OriginalHeight ?? 0));
        }
        return results;
    }

    private async Task<(string DetectModel, string OcrModel, string InpaintModel)> ResolveVisionModelsAsync(Guid userId, CancellationToken ct)
    {
        if (_settingsService is null)
            return ("yolo26+ctd", "paddleocr-vl-1.6", "lama-manga");

        var detect = (await _settingsService.ResolveStageAsync(userId, PipelineStageType.Detect, ct)).ModelId;
        var ocr = (await _settingsService.ResolveStageAsync(userId, PipelineStageType.Ocr, ct)).ModelId;
        var inpaint = (await _settingsService.ResolveStageAsync(userId, PipelineStageType.Inpaint, ct)).ModelId;
        return (detect, ocr, inpaint);
    }

    private static async Task<List<string>> ComputePageHashesAsync(List<UploadedPageInput> pages, CancellationToken ct)
    {
        var hashes = new List<string>(pages.Count);
        foreach (var page in pages)
        {
            if (page.Content.CanSeek) page.Content.Position = 0;
            var hash = await SHA256.HashDataAsync(page.Content, ct);
            if (page.Content.CanSeek) page.Content.Position = 0;
            hashes.Add(Convert.ToHexString(hash).ToLowerInvariant());
        }
        return hashes;
    }

    private static string ComputeCombinedSha256(List<string> pageHashes) =>
        Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(string.Join('|', pageHashes.Select((h, i) => $"{i}:{h}"))))).ToLowerInvariant();

    private static string BuildCacheKey(string sha256, string sourceLang, string targetLang, TranslationQualityProfile profile)
    {
        var key = $"{sha256}:{sourceLang.Trim().ToLowerInvariant()}:{targetLang.Trim().ToLowerInvariant()}:{profile}";
        return key.Length <= 128 ? key : key[..128];
    }

    private static async Task<List<string>> EncodePagesBase64Async(List<UploadedPageInput> pages, CancellationToken ct)
    {
        var encoded = new List<string>(pages.Count);
        foreach (var page in pages)
        {
            if (page.Content.CanSeek) page.Content.Position = 0;
            using var buffer = new MemoryStream();
            await page.Content.CopyToAsync(buffer, ct);
            if (page.Content.CanSeek) page.Content.Position = 0;
            encoded.Add(Convert.ToBase64String(buffer.GetBuffer(), 0, (int)buffer.Length));
        }
        return encoded;
    }

    private static byte[] DecodeBase64Image(string base64OrDataUri)
    {
        var commaIdx = base64OrDataUri.IndexOf(',');
        return Convert.FromBase64String((commaIdx >= 0 ? base64OrDataUri[(commaIdx + 1)..] : base64OrDataUri).Trim());
    }

    private static int ResolveBlockPageIndex(WorkerTranslatedBlockInput block, IReadOnlyList<WorkerSliceMapEntry> sliceMap)
    {
        var blockY = block.Bbox.Length >= 2 ? block.Bbox[1] : 0;
        return sliceMap.FirstOrDefault(s => s.SegmentIndex == block.SegmentIndex && blockY >= s.SegmentYStart && blockY <= s.SegmentYEnd)?.SourcePageIndex
            ?? sliceMap.FirstOrDefault(s => s.SegmentIndex == block.SegmentIndex)?.SourcePageIndex
            ?? 0;
    }

    private sealed record CachedChapterPayload(string? ModelUsed, int BubbleCount, List<TranslatedPageResultDto> Pages);
}
