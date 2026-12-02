using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Wbtoon.Application.Interfaces;
using Wbtoon.Application.Services;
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
    private readonly IGlossaryService? _glossaryService;
    private readonly IGlossaryGuardService? _glossaryGuard;
    private readonly IStorageRouter? _storageRouter;
    private readonly IPipelineStateTracker? _stateTracker;

    [ActivatorUtilitiesConstructor]
    public PageTranslationService(
        AppDbContext db,
        IAiWorkerClient aiWorker,
        ILlmTranslationClient llmClient,
        IStorageProvider storage,
        IDiagnosticTracer tracer,
        IPipelineProgressNotifier? notifier = null,
        IAiProviderSettingsService? settingsService = null,
        IGlossaryService? glossaryService = null,
        IGlossaryGuardService? glossaryGuard = null,
        IStorageRouter? storageRouter = null,
        IPipelineStateTracker? stateTracker = null)
        : this(
            new EfPageTranslationStore(db),
            aiWorker,
            llmClient,
            storage,
            tracer,
            notifier,
            settingsService,
            glossaryService,
            glossaryGuard,
            storageRouter,
            stateTracker)
    {
    }

    public PageTranslationService(
        IPageTranslationStore store,
        IAiWorkerClient aiWorker,
        ILlmTranslationClient llmClient,
        IStorageProvider storage,
        IDiagnosticTracer tracer,
        IPipelineProgressNotifier? notifier = null,
        IAiProviderSettingsService? settingsService = null,
        IGlossaryService? glossaryService = null,
        IGlossaryGuardService? glossaryGuard = null,
        IStorageRouter? storageRouter = null,
        IPipelineStateTracker? stateTracker = null)
    {
        _store = store;
        _aiWorker = aiWorker;
        _llmClient = llmClient;
        _storage = storage;
        _tracer = tracer;
        _notifier = notifier ?? NullPipelineProgressNotifier.Instance;
        _settingsService = settingsService;
        _glossaryService = glossaryService;
        _glossaryGuard = glossaryGuard;
        _storageRouter = storageRouter;
        _stateTracker = stateTracker;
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

    public async Task<LiveScreenTranslateResponseDto> TranslateLiveScreenAsync(
        Guid userId,
        LiveScreenTranslateRequestDto request,
        Guid? traceId = null,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(request.ImageBase64))
            throw new ArgumentException("ImageBase64 is required for live screen translation.", nameof(request));

        var activeTrace = traceId is { } t && t != Guid.Empty ? t : _tracer.StartTrace("PageTranslation.LiveOverlay", "live_overlay", userId);
        var rawBytes = DecodeBase64Image(request.ImageBase64);
        var sha256 = Convert.ToHexString(SHA256.HashData(rawBytes)).ToLowerInvariant();
        var liveCacheKey = BuildCacheKey($"{sha256}:livev3", request.SourceLang, request.TargetLang, TranslationQualityProfile.LiveSpeed);

        var cached = await _store.GetCacheAsync(liveCacheKey, ct);
        if (cached is not null)
        {
            await _store.TouchCacheHitAsync(liveCacheKey, DateTimeOffset.UtcNow, ct);
            var cachedPayload = JsonSerializer.Deserialize<CachedChapterPayload>(cached.TranslatedBlocksJson, JsonOptions);
            var cachedPage = cachedPayload?.Pages.FirstOrDefault();
            var cachedLayers = !string.IsNullOrWhiteSpace(cachedPage?.TextLayersJson)
                ? JsonSerializer.Deserialize<List<WorkerTextLayerDto>>(cachedPage.TextLayersJson, JsonOptions) ?? []
                : [];
            return new LiveScreenTranslateResponseDto(
                activeTrace, CacheHit: true, sha256, cachedPage?.Width ?? 0, cachedPage?.Height ?? 0, cachedLayers);
        }

        var cleanBase64 = Convert.ToBase64String(rawBytes);

        // Zero-render instant mode: skip inpainting, PIL rendering, disk writes, and DB chapter writes.
        // Only run fast OCR + LiveLlm and return lightweight JSON bubble overlays (~1.5-3s per screen).
        var (detectModel, ocrModel, _) = await ResolveVisionModelsAsync(userId, ct);
        var analyzeResult = await _aiWorker.AnalyzeAsync(activeTrace, [cleanBase64], request.SourceLang, detectModel, ocrModel, ct);
        var detectedBlocks = analyzeResult.GetTextBlocks();
        var orderedBlocks = detectedBlocks
            .Where(b => !string.IsNullOrWhiteSpace(b.Text))
            .OrderBy(b => b.ReadingOrder)
            .ToList();

        var dialogueInputs = orderedBlocks
            .Select(b => new DialogueBlockInput(
                b.Id,
                b.Text,
                string.IsNullOrWhiteSpace(b.Lang) || b.Lang == "unknown" ? request.SourceLang : b.Lang))
            .ToList();

        var llmResult = dialogueInputs.Count > 0
            ? await _llmClient.TranslateBatchAsync(new LlmTranslationRequest(
                userId, activeTrace, PipelineStageType.LiveLlm, dialogueInputs, request.TargetLang, null, request.SeriesTitle), ct)
            : new LlmTranslationResult([], string.Empty, string.Empty, false, false, 0, 0, 0, "stop");

        var translatedLookup = llmResult.Blocks.ToDictionary(b => b.Id, StringComparer.Ordinal);
        var layers = new List<WorkerTextLayerDto>(orderedBlocks.Count);
        foreach (var b in orderedBlocks)
        {
            translatedLookup.TryGetValue(b.Id, out var tr);
            var bgR = b.BgRgb is { Length: >= 3 } ? Math.Clamp(b.BgRgb[0], 0, 255) : 255;
            var bgG = b.BgRgb is { Length: >= 3 } ? Math.Clamp(b.BgRgb[1], 0, 255) : 255;
            var bgB = b.BgRgb is { Length: >= 3 } ? Math.Clamp(b.BgRgb[2], 0, 255) : 255;
            var bgLum = 0.2126 * bgR + 0.7152 * bgG + 0.0722 * bgB;
            var fgHex = bgLum >= 140 ? "#111111" : "#FFFFFF";
            var bgHex = $"#{bgR:X2}{bgG:X2}{bgB:X2}";
            var (mappedBbox, mappedFontSize) = MapBlockToPageCoordinates(b, analyzeResult.SliceMap);

            layers.Add(new WorkerTextLayerDto(
                BlockId: b.Id,
                Bbox: mappedBbox,
                SourceText: b.Text,
                TranslatedText: tr?.TranslatedText ?? b.Text,
                FontSize: mappedFontSize,
                TextColorHex: fgHex,
                FontFamily: b.Style?.StyleArchetype ?? "dialogue_sans",
                FontWeight: "bold",
                IsItalic: b.Style?.IsItalic ?? false,
                StrokeColorHex: bgHex,
                ContainerType: b.Style?.ContainerType ?? "speech_bubble",
                InpaintTier: "css_overlay"));
        }

        var firstSlice = analyzeResult.SliceMap.FirstOrDefault();
        var width = firstSlice?.OriginalWidth ?? analyzeResult.NormalizedWidth;
        var height = firstSlice?.OriginalHeight ?? analyzeResult.TotalHeight;

        var cachedPageDto = new TranslatedPageResultDto(
            0, sha256, string.Empty, null, JsonSerializer.Serialize(layers, JsonOptions), width, height);
        if (dialogueInputs.Count == 0 || translatedLookup.Count > 0)
        {
            await _store.UpsertCacheAsync(new ImageHashCache
            {
                CacheKey = liveCacheKey,
                Sha256 = sha256,
                SourceLang = request.SourceLang,
                TargetLang = request.TargetLang,
                DetectedBlocksJson = JsonSerializer.Serialize(detectedBlocks, JsonOptions),
                TranslatedBlocksJson = JsonSerializer.Serialize(new CachedChapterPayload(llmResult.ModelUsed, layers.Count, [cachedPageDto]), JsonOptions),
                RenderedStorageKey = string.Empty,
                LastHitAt = DateTimeOffset.UtcNow
            }, ct);
        }

        return new LiveScreenTranslateResponseDto(activeTrace, CacheHit: false, sha256, width, height, layers);
    }

    private static (int[] Bbox, int FontSize) MapBlockToPageCoordinates(
        WorkerTextBlock block,
        IReadOnlyList<WorkerSliceMapEntry> sliceMap)
    {
        var baseFont = block.FontSizeHint.HasValue ? block.FontSizeHint.Value / 0.75 : 20.0;
        if (block.Bbox is not { Length: >= 4 } || sliceMap.Count == 0)
        {
            return (block.Bbox ?? [], Math.Clamp((int)Math.Round(baseFont), 14, 48));
        }

        var entry = FindSliceEntryForBlock(block.SegmentIndex, block.Bbox, sliceMap);
        if (entry is null)
        {
            return (block.Bbox, Math.Clamp((int)Math.Round(baseFont), 14, 48));
        }

        var bx = block.Bbox[0];
        var by = block.Bbox[1];
        var bw = block.Bbox[2];
        var bh = block.Bbox[3];
        var scale = entry.ScaleFactor > 0 ? entry.ScaleFactor : 1.0;

        var maxW = Math.Max(1, entry.OriginalWidth);
        var maxH = Math.Max(1, entry.OriginalHeight);
        var pageX = Math.Clamp((int)Math.Round(bx / scale), 0, maxW - 1);
        var pageY = Math.Clamp(entry.SourceYStart + (int)Math.Round((by - entry.SegmentYStart) / scale), 0, maxH - 1);
        var pageW = Math.Clamp((int)Math.Round(bw / scale), 1, maxW - pageX);
        var pageH = Math.Clamp((int)Math.Round(bh / scale), 1, maxH - pageY);
        var fontSize = Math.Clamp((int)Math.Round(baseFont / scale), 14, 48);

        return ([pageX, pageY, pageW, pageH], fontSize);
    }

    private static WorkerSliceMapEntry? FindSliceEntryForBlock(
        int segmentIndex,
        int[] bbox,
        IReadOnlyList<WorkerSliceMapEntry> sliceMap)
    {
        var candidates = sliceMap.Where(e => e.SegmentIndex == segmentIndex).ToList();
        if (candidates.Count == 0) return null;
        if (candidates.Count == 1) return candidates[0];

        var by = bbox[1];
        var bh = Math.Max(1, bbox[3]);
        var cy = by + bh / 2.0;

        foreach (var entry in candidates)
        {
            if (cy >= entry.SegmentYStart && cy <= entry.SegmentYEnd)
                return entry;
        }

        return candidates
            .OrderByDescending(entry => Math.Min(by + bh, entry.SegmentYEnd) - Math.Max(by, entry.SegmentYStart))
            .ThenBy(entry => Math.Abs(cy - (entry.SegmentYStart + entry.SegmentYEnd) / 2.0))
            .First();
    }

    private async Task<TranslatePagesResponseDto> HandleCacheHitAsync(
        TranslatePagesRequest request, ImageHashCache cached, Guid traceId, Guid jobId, Stopwatch sw, CancellationToken ct)
    {
        await _store.TouchCacheHitAsync(cached.CacheKey, DateTimeOffset.UtcNow, ct);
        var payload = JsonSerializer.Deserialize<CachedChapterPayload>(cached.TranslatedBlocksJson, JsonOptions);
        var pages = payload?.Pages ?? [];
        var seriesInfo = await _store.EnsureUserAndSeriesWithStorageAsync(
            request.UserId, request.SeriesTitle, request.SourceLang, request.TargetLang, ct);
        var chapterId = await _store.PersistCompletedChapterAsync(new PersistChapterRecord(
            request.UserId, seriesInfo.SeriesId, Guid.NewGuid(), jobId, traceId, request.ChapterNumber,
            request.SeriesTitle, request.SourceLang, request.TargetLang, request.Profile, payload?.ModelUsed ?? "ImageHashCache", pages,
            request.AppendToChapter, request.PageIndexOffset), ct);

        sw.Stop();
        _tracer.RecordStageTelemetry(new StageTelemetryRecord(
            traceId, jobId, 0, "CacheHit", "ImageHashCache", payload?.BubbleCount ?? 0, true, 0, 0, (int)sw.ElapsedMilliseconds));
        _tracer.RecordStep(new FunctionStepRecord(
            traceId, "Wbtoon.Infrastructure", nameof(PageTranslationService), nameof(TranslatePagesAsync),
            new { request.SeriesTitle, request.ChapterNumber, request.Profile, pageCount = request.Pages.Count },
            new { cacheHit = true, cacheKey = cached.CacheKey }, new { chapterId, pageCount = pages.Count }, (int)sw.ElapsedMilliseconds));
        await _notifier.NotifyJobProgressAsync(jobId, request.UserId, "Completed", 100, "Loaded translated pages from SHA-256 cache.", ct);
        if (request.TraceId is null || request.TraceId == Guid.Empty) _tracer.CompleteTrace(traceId, "Success", sw.ElapsedMilliseconds);

        return new TranslatePagesResponseDto(jobId, traceId, seriesInfo.SeriesId, chapterId, CacheHit: true, "Completed", payload?.ModelUsed, pages);
    }

    private async Task<TranslatePagesResponseDto> HandleCacheMissAsync(
        TranslatePagesRequest request, List<UploadedPageInput> orderedPages, List<string> pageHashes,
        string chapterSha256, string cacheKey, Guid traceId, Guid jobId, Stopwatch sw, CancellationToken ct)
    {
        var seriesInfo = await _store.EnsureUserAndSeriesWithStorageAsync(
            request.UserId, request.SeriesTitle, request.SourceLang, request.TargetLang, ct);
        var (detectModel, ocrModel, inpaintModel) = await ResolveVisionModelsAsync(request.UserId, ct);
        var pagesBase64 = await EncodePagesBase64Async(orderedPages, ct);

        await NotifyHeartbeatAsync(jobId, request.UserId, JobStatus.Detecting, 20, "Running bubble detection, OCR, and style cloning...", ct, "Detecting/OCR");
        var analyzeResult = await _aiWorker.AnalyzeAsync(traceId, pagesBase64, request.SourceLang, detectModel, ocrModel, ct);
        var detectedBlocks = analyzeResult.GetTextBlocks();
        _tracer.RecordStageTelemetry(new StageTelemetryRecord(
            traceId, jobId, 0, "DetectAndOcr", $"{detectModel}+{ocrModel}", detectedBlocks.Count, false, 0, 0,
            (int)Math.Round(analyzeResult.GetStageMetrics().Sum(m => m.DurationMs))));

        await NotifyHeartbeatAsync(jobId, request.UserId, JobStatus.Translating, 55, "Retrieving glossary and translating dialogue...", ct);
        var orderedBlocks = detectedBlocks.Where(b => !string.IsNullOrWhiteSpace(b.Text)).OrderBy(b => b.ReadingOrder).ToList();
        var dialogueInputs = orderedBlocks.Select(b => new DialogueBlockInput(
            b.Id, b.Text, string.IsNullOrWhiteSpace(b.Lang) || b.Lang == "unknown" ? request.SourceLang : b.Lang)).ToList();

        var glossaryTerms = _glossaryService is not null && dialogueInputs.Count > 0
            ? await _glossaryService.RetrieveRelevantTermsAsync(
                seriesInfo.SeriesId, dialogueInputs.Select(d => d.SourceText).ToList(), 40, null, ct)
            : null;

        var llmStage = request.Profile == TranslationQualityProfile.LiveSpeed ? PipelineStageType.LiveLlm : PipelineStageType.StudioLlm;
        var llmResult = dialogueInputs.Count > 0
            ? await _llmClient.TranslateBatchAsync(new LlmTranslationRequest(
                request.UserId, traceId, llmStage, dialogueInputs, request.TargetLang, glossaryTerms, request.SeriesTitle), ct)
            : new LlmTranslationResult([], string.Empty, string.Empty, false, false, 0, 0, 0, "stop");

        var finalBlocks = await ApplyGlossaryGuardAndSaveCandidatesAsync(
            seriesInfo.SeriesId, traceId, dialogueInputs, llmResult, ct);

        _tracer.RecordStageTelemetry(new StageTelemetryRecord(
            traceId, jobId, 0, "Translating", llmResult.ModelUsed, orderedBlocks.Count, false, llmResult.TokensIn, llmResult.TokensOut, llmResult.LatencyMs));

        var translatedLookup = finalBlocks.ToDictionary(b => b.Id, StringComparer.Ordinal);
        var renderInputs = detectedBlocks.Select(b =>
        {
            translatedLookup.TryGetValue(b.Id, out var tr);
            return new WorkerTranslatedBlockInput(
                b.Id, tr?.TranslatedText ?? b.Text, b.Text, b.Polygon, b.Bbox, b.BubbleMaskBbox,
                b.IsSolidBubble, b.BgRgb, b.BgVariance, b.FontSizeHint, b.SegmentIndex, b.ReadingOrder, b.Lang,
                b.Style, tr?.StyleHint);
        }).ToList();

        await NotifyHeartbeatAsync(jobId, request.UserId, JobStatus.Inpainting, 80, "Inpainting bubbles and typesetting cloned Turkish styles...", ct, "Inpainting/Typesetting");
        var renderResult = await _aiWorker.RenderAsync(traceId, pagesBase64, analyzeResult.SliceMap, renderInputs, inpaintModel, ct);
        _tracer.RecordStageTelemetry(new StageTelemetryRecord(
            traceId, jobId, 0, "InpaintingAndTypesetting", inpaintModel, renderInputs.Count, false, 0, 0,
            (int)Math.Round(renderResult.GetStageMetrics().Sum(m => m.DurationMs))));

        var pageResults = await SavePagesToStorageAsync(
            orderedPages, pageHashes, seriesInfo, request.ChapterNumber, jobId, analyzeResult.SliceMap, renderInputs, renderResult, ct);
        var chapterId = await _store.PersistCompletedChapterAsync(new PersistChapterRecord(
            request.UserId, seriesInfo.SeriesId, Guid.NewGuid(), jobId, traceId, request.ChapterNumber,
            request.SeriesTitle, request.SourceLang, request.TargetLang, request.Profile, llmResult.ModelUsed, pageResults,
            request.AppendToChapter, request.PageIndexOffset), ct);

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
            new { request.SeriesTitle, request.ChapterNumber, request.Profile, pageCount = orderedPages.Count, storageTarget = seriesInfo.StorageTarget.ToString() },
            new { cacheHit = false, bubbleCount = detectedBlocks.Count, llmResult.ModelUsed, glossaryInjected = glossaryTerms?.Count ?? 0 },
            new { chapterId, pageCount = pageResults.Count }, (int)sw.ElapsedMilliseconds));
        await NotifyHeartbeatAsync(jobId, request.UserId, JobStatus.Completed, 100, "Chapter translation completed.", ct);
        if (request.TraceId is null || request.TraceId == Guid.Empty) _tracer.CompleteTrace(traceId, "Success", sw.ElapsedMilliseconds);

        return new TranslatePagesResponseDto(jobId, traceId, seriesInfo.SeriesId, chapterId, CacheHit: false, "Completed", llmResult.ModelUsed, pageResults);
    }

    private async Task<IReadOnlyList<TranslatedDialogueBlock>> ApplyGlossaryGuardAndSaveCandidatesAsync(
        Guid seriesId, Guid traceId, List<DialogueBlockInput> dialogueInputs, LlmTranslationResult llmResult, CancellationToken ct)
    {
        var blocks = llmResult.Blocks;
        if (_glossaryService is not null && _glossaryGuard is not null && blocks.Count > 0)
        {
            var allTerms = await _glossaryService.GetTermsAsync(seriesId, null, ct);
            var lockedMap = allTerms.Where(t => t.IsLocked)
                .ToDictionary(t => t.SourceTerm, t => t.TargetTerm, StringComparer.OrdinalIgnoreCase);

            if (lockedMap.Count > 0)
            {
                var audit = _glossaryGuard.AuditAndRepair(dialogueInputs, blocks, lockedMap);
                blocks = audit.RepairedBlocks;
                if (audit.ViolationsFound > 0)
                {
                    _tracer.RecordStep(new FunctionStepRecord(
                        traceId, "Wbtoon.Application", nameof(DeterministicGlossaryGuard), "AuditAndRepair",
                        new { lockedCount = lockedMap.Count }, null, new { audit.ViolationsFound }, 0, Status: "Repaired"));
                }
            }
        }

        if (_glossaryService is not null && llmResult.GlossaryCandidates is { Count: > 0 })
        {
            await _glossaryService.ImportTermsAsync(
                seriesId,
                llmResult.GlossaryCandidates.Select(c => new GlossaryImportTermDto(
                    c.SourceTerm, c.TargetTerm, c.Category, "Otomatik çıkarılan seri terimi", IsLocked: false)).ToList(),
                ct);
        }

        return blocks;
    }

    private async Task NotifyHeartbeatAsync(
        Guid jobId, Guid userId, JobStatus status, int percent, string message, CancellationToken ct = default, string? stageLabel = null)
    {
        if (_stateTracker is not null)
        {
            await _stateTracker.RecordHeartbeatAsync(jobId, userId, status, percent, message, ct);
        }
        else
        {
            await _notifier.NotifyJobProgressAsync(jobId, userId, stageLabel ?? status.ToString(), percent, message, ct);
        }
    }

    private async Task<List<TranslatedPageResultDto>> SavePagesToStorageAsync(
        List<UploadedPageInput> orderedPages, List<string> pageHashes, SeriesStorageInfo seriesInfo, decimal chapterNumber,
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
            var rawKey = $"series/{seriesInfo.SeriesId:N}/ch-{chapterNumber}/{jobId:N}/raw_{page.PageIndex}{ext.ToLowerInvariant()}";

            if (page.Content.CanSeek) page.Content.Position = 0;
            var savedRawKey = _storageRouter is not null
                ? await _storageRouter.SaveAsync(seriesInfo.StorageTarget, seriesInfo.StorageFolderRef, rawKey, page.Content, page.ContentType, ct)
                : await _storage.SaveAsync(rawKey, page.Content, page.ContentType, ct);

            renderedPagesByIdx.TryGetValue(page.PageIndex, out var renderedDto);
            var imgBase64 = renderedDto?.ImageBase64 ?? (i < renderedBase64.Count ? renderedBase64[i] : null);
            string? savedTranslatedKey = null;
            if (!string.IsNullOrWhiteSpace(imgBase64))
            {
                var translatedBytes = DecodeBase64Image(imgBase64);
                var isWebp = translatedBytes.Length >= 12 &&
                    translatedBytes[0] == (byte)'R' && translatedBytes[1] == (byte)'I' &&
                    translatedBytes[2] == (byte)'F' && translatedBytes[3] == (byte)'F' &&
                    translatedBytes[8] == (byte)'W' && translatedBytes[9] == (byte)'E' &&
                    translatedBytes[10] == (byte)'B' && translatedBytes[11] == (byte)'P';
                var outExt = isWebp ? ".webp" : ".png";
                var outMime = isWebp ? "image/webp" : "image/png";
                await using var translatedStream = new MemoryStream(translatedBytes, writable: false);
                var translatedKey = $"series/{seriesInfo.SeriesId:N}/ch-{chapterNumber}/{jobId:N}/translated_{page.PageIndex}{outExt}";
                savedTranslatedKey = _storageRouter is not null
                    ? await _storageRouter.SaveAsync(seriesInfo.StorageTarget, seriesInfo.StorageFolderRef, translatedKey, translatedStream, outMime, ct)
                    : await _storage.SaveAsync(translatedKey, translatedStream, outMime, ct);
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
        var key = $"{sha256}:{sourceLang.Trim().ToLowerInvariant()}:{targetLang.Trim().ToLowerInvariant()}:{profile}:v3";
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
