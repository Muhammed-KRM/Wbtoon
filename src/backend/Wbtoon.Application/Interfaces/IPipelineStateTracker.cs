using Wbtoon.Domain.Enums;

namespace Wbtoon.Application.Interfaces;

public sealed record TranslationJobDto(
    Guid Id,
    Guid ChapterId,
    string SeriesTitle,
    decimal ChapterNumber,
    Guid TraceId,
    JobStatus Status,
    TranslationQualityProfile Profile,
    int ProgressPercent,
    string? CurrentStageMessage,
    string? ErrorMessage,
    DateTimeOffset? LastHeartbeatAt,
    int RetryCount,
    bool IsPaused,
    DateTimeOffset CreatedAt,
    DateTimeOffset? CompletedAt);

public interface IPipelineStateTracker
{
    Task RecordHeartbeatAsync(
        Guid jobId,
        Guid userId,
        JobStatus status,
        int progressPercent,
        string stageMessage,
        CancellationToken ct = default);

    Task MarkCompletedAsync(Guid jobId, Guid userId, string? modelUsed = null, CancellationToken ct = default);

    Task MarkFailedAsync(Guid jobId, Guid userId, string errorMessage, CancellationToken ct = default);

    Task<int> RecoverZombieJobsAsync(TimeSpan? staleThreshold = null, CancellationToken ct = default);

    Task<IReadOnlyList<TranslationJobDto>> GetJobsAsync(Guid userId, int limit = 50, CancellationToken ct = default);
}
