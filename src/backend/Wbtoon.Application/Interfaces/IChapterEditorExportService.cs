namespace Wbtoon.Application.Interfaces;

public sealed record EditableTextLayerDto(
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
    double RotationDeg = 0.0,
    string ContainerType = "speech_bubble");

public sealed record ReRenderPageLayersRequestDto(
    IReadOnlyList<EditableTextLayerDto> Layers,
    string? InpaintModel = null);

public sealed record ExportedArchiveResult(
    byte[] Bytes,
    string ContentType,
    string FileName);

public interface IChapterEditorStore
{
    Task<Domain.Entities.Chapter?> GetChapterWithPagesAsync(Guid chapterId, CancellationToken ct = default);
    Task SaveChangesAsync(CancellationToken ct = default);
}

public interface IChapterEditorExportService
{
    Task<TranslatedPageResultDto> ReRenderPageLayersAsync(
        Guid userId,
        Guid chapterId,
        int pageIndex,
        ReRenderPageLayersRequestDto request,
        Guid? traceId = null,
        CancellationToken ct = default);

    Task<ExportedArchiveResult> ExportChapterAsync(
        Guid userId,
        Guid chapterId,
        string format,
        Guid? traceId = null,
        CancellationToken ct = default);
}
