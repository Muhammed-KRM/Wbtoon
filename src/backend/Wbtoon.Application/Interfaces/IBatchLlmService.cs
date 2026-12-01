namespace Wbtoon.Application.Interfaces;

public sealed record BatchDialogueChapterItem(
    Guid ChapterId,
    string SeriesTitle,
    decimal ChapterNumber,
    string TargetLang,
    IReadOnlyList<DialogueBlockInput> Blocks);

public sealed record SubmitBatchLlmRequestDto(
    string ModelId,
    IReadOnlyList<BatchDialogueChapterItem> Chapters);

public sealed record BatchLlmSubmitResultDto(
    Guid BatchId,
    string Provider,
    string ModelId,
    int RequestCount,
    int EstimatedDiscountPercent,
    string ModeUsed,
    string JsonlPreview);

public interface IBatchLlmService
{
    string BuildBatchJsonlPayload(string modelId, IReadOnlyList<BatchDialogueChapterItem> chapters);

    Task<BatchLlmSubmitResultDto> SubmitBatchAsync(
        Guid userId,
        SubmitBatchLlmRequestDto request,
        Guid? traceId = null,
        CancellationToken ct = default);
}
