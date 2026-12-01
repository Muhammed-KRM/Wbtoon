using Wbtoon.Domain.Enums;

namespace Wbtoon.Domain.Entities;

public sealed class GlossaryTerm
{
    public Guid Id { get; set; }
    public Guid SeriesId { get; set; }
    public string SourceTerm { get; set; } = string.Empty;
    public string TargetTerm { get; set; } = string.Empty;
    public string Category { get; set; } = "Character";
    public string? ToneOrNotes { get; set; }
    public bool IsLocked { get; set; }
    public float[]? Embedding { get; set; }
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;

    public Series? Series { get; set; }
}

public sealed class TranslationJob
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid ChapterId { get; set; }
    public Guid TraceId { get; set; }
    public JobStatus Status { get; set; } = JobStatus.Queued;
    public TranslationQualityProfile Profile { get; set; } = TranslationQualityProfile.StudioQuality;
    public string? ModelSnapshotJson { get; set; }
    public int ProgressPercent { get; set; }
    public string? CurrentStageMessage { get; set; }
    public string? ErrorMessage { get; set; }
    public DateTimeOffset? LastHeartbeatAt { get; set; }
    public int RetryCount { get; set; }
    public bool IsPaused { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? CompletedAt { get; set; }

    public Chapter? Chapter { get; set; }
}

public sealed class DownloadQueueItem
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public Guid? SeriesId { get; set; }
    public string SeriesTitle { get; set; } = string.Empty;
    public Guid ChapterId { get; set; }
    public decimal ChapterNumber { get; set; }
    public string? SourceUrl { get; set; }
    public string PageUrlsJson { get; set; } = "[]";
    public string CaptureMode { get; set; } = "dom_network";
    public string Status { get; set; } = "Queued";
    public int RetryCount { get; set; }
    public bool IsPaused { get; set; }
    public string? LastError { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class ImageHashCache
{
    public string CacheKey { get; set; } = string.Empty; // "{sha256}:{sourceLang}:{targetLang}:{profile}"
    public string Sha256 { get; set; } = string.Empty;
    public string SourceLang { get; set; } = "ko";
    public string TargetLang { get; set; } = "tr";
    public string DetectedBlocksJson { get; set; } = "[]";
    public string TranslatedBlocksJson { get; set; } = "[]";
    public string? RenderedStorageKey { get; set; }
    public DateTimeOffset LastHitAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class AiProviderConfig
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string SettingsEncryptedJson { get; set; } = "{}";
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}
