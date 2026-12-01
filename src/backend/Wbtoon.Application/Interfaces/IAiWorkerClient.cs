using System.Text.Json;

namespace Wbtoon.Application.Interfaces;

public sealed record WorkerPoint2D(double X, double Y);

public sealed record WorkerTextStyleDto(
    string ContainerType = "speech_bubble",
    int[]? FgRgb = null,
    bool HasGradient = false,
    int[]? GradientEndRgb = null,
    int[]? StrokeRgb = null,
    int StrokeWidthPx = 0,
    string FontWeight = "regular",
    bool IsItalic = false,
    double RotationDeg = 0.0,
    bool HasGlow = false,
    int[]? GlowRgb = null,
    bool HasDropShadow = false,
    string StyleArchetype = "dialogue_sans",
    bool StyleExplicit = false);

public sealed record WorkerTextBlock(
    string Id,
    IReadOnlyList<WorkerPoint2D> Polygon,
    int[] Bbox,
    int[]? BubbleMaskBbox,
    string Text,
    string Lang,
    double Confidence,
    int ReadingOrder,
    bool IsSolidBubble,
    int[] BgRgb,
    double BgVariance,
    double? FontSizeHint,
    int SegmentIndex,
    WorkerTextStyleDto? Style = null);

public sealed record WorkerSliceMapEntry(
    int SegmentIndex,
    int SourcePageIndex,
    int SourceYStart,
    int SourceYEnd,
    int SegmentYStart,
    int SegmentYEnd,
    double ScaleFactor,
    int OriginalWidth,
    int OriginalHeight);

public sealed record WorkerStitchedSegment(
    int SegmentIndex,
    int Width,
    int Height,
    int GlobalYStart,
    int GlobalYEnd,
    IReadOnlyList<WorkerSliceMapEntry> SliceEntries);

public sealed record WorkerFunctionStepTelemetry(
    string StepId,
    string ServiceName,
    string ClassName,
    string MethodName,
    string InputSummary,
    Dictionary<string, object?>? LocalVars,
    double DurationMs,
    double VramUsedMb,
    string Status,
    string? ErrorMessage,
    DateTimeOffset StartedAtUtc);

public sealed record WorkerStageMetrics(
    string StageName,
    double DurationMs,
    double VramUsedMb,
    int ItemsProcessed,
    string ExecutionProvider);

public sealed record AiWorkerAnalyzeResponse(
    string? TraceId,
    string? JobId,
    int NormalizedWidth,
    int TotalHeight,
    IReadOnlyList<WorkerStitchedSegment> Segments,
    IReadOnlyList<WorkerSliceMapEntry> SliceMap,
    IReadOnlyList<WorkerTextBlock>? Blocks,
    IReadOnlyList<WorkerTextBlock>? TextBlocks,
    IReadOnlyList<WorkerStageMetrics>? Metrics,
    IReadOnlyList<WorkerStageMetrics>? StageMetrics,
    IReadOnlyList<WorkerFunctionStepTelemetry>? Steps,
    IReadOnlyList<WorkerFunctionStepTelemetry>? Telemetry)
{
    public IReadOnlyList<WorkerTextBlock> GetTextBlocks() =>
        Blocks is { Count: > 0 } ? Blocks : TextBlocks ?? [];

    public IReadOnlyList<WorkerStageMetrics> GetStageMetrics() =>
        Metrics is { Count: > 0 } ? Metrics : StageMetrics ?? [];

    public IReadOnlyList<WorkerFunctionStepTelemetry> GetTelemetrySteps() =>
        Steps is { Count: > 0 } ? Steps : Telemetry ?? [];
}

public sealed record WorkerTranslatedBlockInput(
    string Id,
    string TranslatedText,
    string SourceText,
    IReadOnlyList<WorkerPoint2D> Polygon,
    int[] Bbox,
    int[]? BubbleMaskBbox,
    bool IsSolidBubble,
    int[] BgRgb,
    double BgVariance,
    double? FontSizeHint,
    int SegmentIndex,
    int ReadingOrder,
    string Lang,
    WorkerTextStyleDto? Style = null,
    string? StyleHint = null);

public sealed record WorkerTextLayerDto(
    string BlockId,
    int[] Bbox,
    string SourceText,
    string TranslatedText,
    int FontSize,
    string TextColorHex,
    string FontFamily = "dialogue_sans",
    string FontWeight = "regular",
    bool IsItalic = false,
    string? StrokeColorHex = null,
    int StrokeWidth = 0,
    string? GradientEndHex = null,
    string? GlowColorHex = null,
    double RotationDeg = 0.0,
    string ContainerType = "speech_bubble",
    string InpaintTier = "solid_fill");

public sealed record WorkerRenderedPageDto(
    int PageIndex,
    int Width,
    int Height,
    string ImageBase64,
    IReadOnlyList<WorkerTextLayerDto> TextLayers);

public sealed record AiWorkerRenderResponse(
    string? TraceId,
    string? JobId,
    IReadOnlyList<WorkerRenderedPageDto>? Pages,
    IReadOnlyList<string>? RenderedPagesBase64,
    IReadOnlyList<string>? PagesBase64,
    JsonElement? TextLayers,
    IReadOnlyList<WorkerStageMetrics>? Metrics,
    IReadOnlyList<WorkerStageMetrics>? StageMetrics,
    IReadOnlyList<WorkerFunctionStepTelemetry>? Steps,
    IReadOnlyList<WorkerFunctionStepTelemetry>? Telemetry)
{
    public IReadOnlyList<string> GetRenderedPages() =>
        Pages is { Count: > 0 }
            ? Pages.OrderBy(p => p.PageIndex).Select(p => p.ImageBase64).ToList()
            : RenderedPagesBase64 is { Count: > 0 }
                ? RenderedPagesBase64
                : PagesBase64 ?? [];

    public IReadOnlyList<WorkerStageMetrics> GetStageMetrics() =>
        Metrics is { Count: > 0 } ? Metrics : StageMetrics ?? [];

    public IReadOnlyList<WorkerFunctionStepTelemetry> GetTelemetrySteps() =>
        Steps is { Count: > 0 } ? Steps : Telemetry ?? [];
}

public interface IAiWorkerClient
{
    Task<AiWorkerAnalyzeResponse> AnalyzeAsync(
        Guid traceId,
        IReadOnlyList<string> pagesBase64,
        string sourceLang,
        string detectModel,
        string ocrModel,
        CancellationToken ct = default);

    Task<AiWorkerRenderResponse> RenderAsync(
        Guid traceId,
        IReadOnlyList<string> pagesBase64,
        IReadOnlyList<WorkerSliceMapEntry> sliceMap,
        IReadOnlyList<WorkerTranslatedBlockInput> translatedBlocks,
        string inpaintModel,
        CancellationToken ct = default);
}
