namespace Wbtoon.Application.Interfaces;

public sealed record EnqueueChapterDownloadItem(
    string SeriesTitle,
    decimal ChapterNumber,
    string? SourceUrl = null,
    IReadOnlyList<string>? PageUrls = null,
    string CaptureMode = "dom_network");

public sealed record EnqueueDownloadsRequest(
    IReadOnlyList<EnqueueChapterDownloadItem> Chapters);

public sealed record DownloadQueueItemDto(
    Guid Id,
    Guid? SeriesId,
    string SeriesTitle,
    Guid ChapterId,
    decimal ChapterNumber,
    string? SourceUrl,
    string CaptureMode,
    string Status,
    int RetryCount,
    bool IsPaused,
    string? LastError,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt);

public interface IBatchDownloadOrchestrator
{
    Task<IReadOnlyList<DownloadQueueItemDto>> EnqueueAsync(
        Guid userId,
        EnqueueDownloadsRequest request,
        CancellationToken ct = default);

    Task<IReadOnlyList<DownloadQueueItemDto>> GetQueueAsync(
        Guid userId,
        int limit = 100,
        CancellationToken ct = default);

    Task<DownloadQueueItemDto?> PauseAsync(Guid userId, Guid itemId, CancellationToken ct = default);
    Task<DownloadQueueItemDto?> ResumeAsync(Guid userId, Guid itemId, CancellationToken ct = default);
    Task<DownloadQueueItemDto?> RetryAsync(Guid userId, Guid itemId, CancellationToken ct = default);
}
