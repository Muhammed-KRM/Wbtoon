using Wbtoon.Domain.Enums;

namespace Wbtoon.Domain.Entities;

public sealed class User
{
    public Guid Id { get; set; }
    public string Email { get; set; } = string.Empty;
    public string DisplayName { get; set; } = string.Empty;
    public string PasswordHash { get; set; } = string.Empty;
    public string PreferredTargetLang { get; set; } = "tr";
    public int CreditBalance { get; set; } = 1000;
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public ICollection<Series> SeriesList { get; set; } = new List<Series>();
    public ICollection<AiProviderConfig> AiConfigs { get; set; } = new List<AiProviderConfig>();
}

public sealed class Series
{
    public Guid Id { get; set; }
    public Guid UserId { get; set; }
    public string Title { get; set; } = string.Empty;
    public string SourceLang { get; set; } = "ko";
    public string TargetLang { get; set; } = "tr";
    public string? SourceUrl { get; set; }
    public StorageTargetType StorageTarget { get; set; } = StorageTargetType.CloudR2Minio;
    public string? StorageFolderRef { get; set; }
    public string? CoverStorageKey { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public User? User { get; set; }
    public ICollection<Chapter> Chapters { get; set; } = new List<Chapter>();
    public ICollection<GlossaryTerm> GlossaryTerms { get; set; } = new List<GlossaryTerm>();
}

public sealed class Chapter
{
    public Guid Id { get; set; }
    public Guid SeriesId { get; set; }
    public decimal ChapterNumber { get; set; }
    public string Title { get; set; } = string.Empty;
    public string? SourceUrl { get; set; }
    public JobStatus Status { get; set; } = JobStatus.Queued;
    public int TotalPages { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;

    public Series? Series { get; set; }
    public ICollection<ChapterPage> Pages { get; set; } = new List<ChapterPage>();
    public ICollection<TranslationJob> Jobs { get; set; } = new List<TranslationJob>();
}

public sealed class ChapterPage
{
    public Guid Id { get; set; }
    public Guid ChapterId { get; set; }
    public int PageIndex { get; set; }
    public string Sha256 { get; set; } = string.Empty;
    public int Width { get; set; }
    public int Height { get; set; }
    public string RawStorageKey { get; set; } = string.Empty;
    public string? TranslatedStorageKey { get; set; }
    public string? TextLayersJson { get; set; }

    public Chapter? Chapter { get; set; }
}
