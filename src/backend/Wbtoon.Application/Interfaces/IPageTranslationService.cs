using Wbtoon.Domain.Enums;

namespace Wbtoon.Application.Interfaces;

public sealed record UploadedPageInput(
    int PageIndex,
    string FileName,
    string ContentType,
    Stream Content);

public sealed record TranslatePagesRequest(
    Guid UserId,
    string SeriesTitle,
    decimal ChapterNumber,
    string SourceLang,
    string TargetLang,
    TranslationQualityProfile Profile,
    IReadOnlyList<UploadedPageInput> Pages,
    Guid? JobId = null,
    Guid? TraceId = null,
    bool AppendToChapter = false,
    int PageIndexOffset = 0);

public sealed record TranslatedPageResultDto(
    int PageIndex,
    string Sha256,
    string RawStorageKey,
    string? TranslatedStorageKey,
    string? TextLayersJson,
    int Width,
    int Height);

public sealed record TranslatePagesResponseDto(
    Guid JobId,
    Guid TraceId,
    Guid SeriesId,
    Guid ChapterId,
    bool CacheHit,
    string Status,
    string? ModelUsed,
    IReadOnlyList<TranslatedPageResultDto> Pages);

public sealed record ChapterSummaryDto(
    Guid ChapterId,
    Guid SeriesId,
    string SeriesTitle,
    decimal ChapterNumber,
    string Title,
    string SourceLang,
    string TargetLang,
    string Status,
    int TotalPages,
    DateTimeOffset CreatedAt);

public sealed record ChapterDetailDto(
    Guid ChapterId,
    Guid SeriesId,
    string SeriesTitle,
    decimal ChapterNumber,
    string Title,
    string SourceLang,
    string TargetLang,
    string Status,
    int TotalPages,
    DateTimeOffset CreatedAt,
    IReadOnlyList<TranslatedPageResultDto> Pages);

public sealed record PersistChapterRecord(
    Guid UserId,
    Guid SeriesId,
    Guid ChapterId,
    Guid JobId,
    Guid TraceId,
    decimal ChapterNumber,
    string SeriesTitle,
    string SourceLang,
    string TargetLang,
    TranslationQualityProfile Profile,
    string? ModelUsed,
    IReadOnlyList<TranslatedPageResultDto> Pages,
    bool AppendToChapter = false,
    int PageIndexOffset = 0);

public sealed record SeriesStorageInfo(
    Guid SeriesId,
    StorageTargetType StorageTarget,
    string? StorageFolderRef);

public interface IPageTranslationStore
{
    Task<Domain.Entities.ImageHashCache?> GetCacheAsync(string cacheKey, CancellationToken ct);
    Task TouchCacheHitAsync(string cacheKey, DateTimeOffset hitAt, CancellationToken ct);
    Task UpsertCacheAsync(Domain.Entities.ImageHashCache entry, CancellationToken ct);
    Task<Guid> EnsureUserAndSeriesAsync(Guid userId, string seriesTitle, string sourceLang, string targetLang, CancellationToken ct);
    Task<SeriesStorageInfo> EnsureUserAndSeriesWithStorageAsync(Guid userId, string seriesTitle, string sourceLang, string targetLang, CancellationToken ct) =>
        EnsureUserAndSeriesAsync(userId, seriesTitle, sourceLang, targetLang, ct)
            .ContinueWith(t => new SeriesStorageInfo(t.Result, StorageTargetType.LocalFolder, null), TaskScheduler.Default);
    Task<Guid> PersistCompletedChapterAsync(PersistChapterRecord record, CancellationToken ct);
    Task<IReadOnlyList<ChapterSummaryDto>> GetChaptersAsync(Guid userId, CancellationToken ct);
    Task<ChapterDetailDto?> GetChapterDetailAsync(Guid chapterId, CancellationToken ct);
}

public sealed record LiveScreenTranslateRequestDto(
    string ImageBase64,
    string SourceLang = "ko",
    string TargetLang = "tr",
    string? SeriesTitle = null,
    long? FrameSignature = null);

public sealed record LiveScreenTranslateResponseDto(
    Guid TraceId,
    bool CacheHit,
    string FrameSha256,
    int Width,
    int Height,
    IReadOnlyList<WorkerTextLayerDto> Layers);

public interface IPageTranslationService
{
    Task<TranslatePagesResponseDto> TranslatePagesAsync(
        TranslatePagesRequest request,
        CancellationToken ct = default);

    Task<LiveScreenTranslateResponseDto> TranslateLiveScreenAsync(
        Guid userId,
        LiveScreenTranslateRequestDto request,
        Guid? traceId = null,
        CancellationToken ct = default);

    Task<IReadOnlyList<ChapterSummaryDto>> GetChaptersAsync(
        Guid userId,
        CancellationToken ct = default);

    Task<ChapterDetailDto?> GetChapterDetailAsync(
        Guid chapterId,
        CancellationToken ct = default);
}
