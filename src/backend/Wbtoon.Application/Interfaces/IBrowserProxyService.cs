using Wbtoon.Domain.Enums;

namespace Wbtoon.Application.Interfaces;

public sealed record BrowserImageCandidateDto(
    int Index,
    string Url,
    string? Alt);

public sealed record BrowserLinkCandidateDto(
    string Text,
    string Url,
    bool IsChapterLink);

public sealed record BrowserInspectResponseDto(
    string RequestedUrl,
    string FinalUrl,
    string Title,
    bool SafetyBlocked,
    string? SafetyReason,
    string SanitizedHtml,
    IReadOnlyList<BrowserImageCandidateDto> Images,
    IReadOnlyList<BrowserLinkCandidateDto> Links);

public sealed record TranslateRemoteImagesRequestDto(
    string PageUrl,
    IReadOnlyList<string> ImageUrls,
    string SeriesTitle = "Webtoon Seri",
    decimal ChapterNumber = 1,
    string SourceLang = "ko",
    string TargetLang = "tr",
    TranslationQualityProfile Profile = TranslationQualityProfile.StudioQuality,
    Guid? JobId = null,
    bool AppendToChapter = false,
    int PageIndexOffset = 0);

public interface IBrowserProxyService
{
    Task<BrowserInspectResponseDto> InspectPageAsync(
        Guid userId,
        string urlOrQuery,
        Guid? traceId = null,
        CancellationToken ct = default);

    Task<(byte[] Bytes, string ContentType)> FetchRemoteImageAsync(
        string imageUrl,
        string? refererUrl,
        CancellationToken ct = default);

    Task<TranslatePagesResponseDto> TranslateRemoteImagesAsync(
        Guid userId,
        TranslateRemoteImagesRequestDto request,
        Guid? traceId = null,
        CancellationToken ct = default);
}
