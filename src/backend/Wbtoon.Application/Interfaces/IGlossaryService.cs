using Wbtoon.Domain.Enums;

namespace Wbtoon.Application.Interfaces;

public sealed record SeriesDto(
    Guid Id,
    string Title,
    string SourceLang,
    string TargetLang,
    string? SourceUrl,
    StorageTargetType StorageTarget,
    string? StorageFolderRef,
    int ChapterCount,
    int GlossaryTermCount,
    DateTimeOffset CreatedAt);

public sealed record CreateOrUpdateSeriesRequest(
    string Title,
    string SourceLang = "ko",
    string TargetLang = "tr",
    string? SourceUrl = null,
    StorageTargetType StorageTarget = StorageTargetType.LocalFolder,
    string? StorageFolderRef = null);

public sealed record UpdateSeriesStorageRequest(
    StorageTargetType StorageTarget,
    string? StorageFolderRef = null);

public sealed record GlossaryTermDto(
    Guid Id,
    Guid SeriesId,
    string SourceTerm,
    string TargetTerm,
    string Category,
    string? ToneOrNotes,
    bool IsLocked,
    bool HasEmbedding,
    DateTimeOffset UpdatedAt);

public sealed record UpsertGlossaryTermRequest(
    string SourceTerm,
    string TargetTerm,
    string Category = "Character",
    string? ToneOrNotes = null,
    bool IsLocked = false,
    float[]? Embedding = null);

public sealed record GlossaryImportTermDto(
    string SourceTerm,
    string TargetTerm,
    string Category = "Character",
    string? ToneOrNotes = null,
    bool IsLocked = false);

public interface IGlossaryService
{
    Task<IReadOnlyList<SeriesDto>> GetSeriesListAsync(Guid userId, CancellationToken ct = default);
    Task<SeriesDto> CreateOrUpdateSeriesAsync(Guid userId, CreateOrUpdateSeriesRequest request, CancellationToken ct = default);
    Task<SeriesDto?> UpdateSeriesStorageAsync(Guid userId, Guid seriesId, UpdateSeriesStorageRequest request, CancellationToken ct = default);

    Task<IReadOnlyList<GlossaryTermDto>> GetTermsAsync(Guid seriesId, string? search = null, CancellationToken ct = default);
    Task<GlossaryTermDto> UpsertTermAsync(Guid seriesId, UpsertGlossaryTermRequest request, CancellationToken ct = default);
    Task<bool> DeleteTermAsync(Guid seriesId, Guid termId, CancellationToken ct = default);
    Task<int> ImportTermsAsync(Guid seriesId, IReadOnlyList<GlossaryImportTermDto> terms, CancellationToken ct = default);
    Task<IReadOnlyDictionary<string, string>> RetrieveRelevantTermsAsync(
        Guid seriesId,
        IReadOnlyList<string> sourceLines,
        int maxTerms = 40,
        float[]? queryEmbedding = null,
        CancellationToken ct = default);
}
