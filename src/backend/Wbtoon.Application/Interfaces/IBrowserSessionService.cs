using Wbtoon.Domain.Enums;

namespace Wbtoon.Application.Interfaces;

public sealed record BrowserSessionOpenRequestDto(
    string UrlOrQuery,
    int ViewportWidth = 1280,
    int ViewportHeight = 800,
    string? SessionId = null);

public sealed record BrowserSessionInputDto(
    string Type,
    double X = 0,
    double Y = 0,
    double DeltaX = 0,
    double DeltaY = 0,
    string? Button = "left",
    string? Key = null,
    string? Text = null);

public sealed record BrowserSessionStateDto(
    string SessionId,
    string CurrentUrl,
    string Title,
    int ViewportWidth,
    int ViewportHeight,
    bool LiveEngineAvailable,
    bool SafetyBlocked,
    string? SafetyReason,
    string? FrameBase64Jpeg,
    IReadOnlyList<BrowserImageCandidateDto> Images,
    IReadOnlyList<BrowserLinkCandidateDto> Links);

public sealed record TranslateBrowserSessionRequestDto(
    string SeriesTitle = "Webtoon Seri",
    decimal ChapterNumber = 1,
    string SourceLang = "en",
    string TargetLang = "tr",
    TranslationQualityProfile Profile = TranslationQualityProfile.StudioQuality,
    IReadOnlyList<string>? SelectedImageUrls = null,
    Guid? JobId = null);

public interface IBrowserSessionFrameNotifier
{
    Task NotifyFrameAsync(
        string sessionId,
        string base64Jpeg,
        string currentUrl,
        string title,
        bool safetyBlocked,
        string? safetyReason,
        CancellationToken ct = default);
}

public interface IBrowserSessionService
{
    Task<BrowserSessionStateDto> OpenOrNavigateAsync(
        Guid userId,
        BrowserSessionOpenRequestDto request,
        Guid? traceId = null,
        CancellationToken ct = default);

    Task<BrowserSessionStateDto?> GetStateAsync(string sessionId, CancellationToken ct = default);

    Task<BrowserSessionStateDto> SendInputAsync(
        Guid userId,
        string sessionId,
        BrowserSessionInputDto input,
        CancellationToken ct = default);

    Task<BrowserSessionStateDto> CaptureDomStripsAsync(
        Guid userId,
        string sessionId,
        Guid? traceId = null,
        CancellationToken ct = default);

    Task<TranslatePagesResponseDto> TranslateSessionStripsAsync(
        Guid userId,
        string sessionId,
        TranslateBrowserSessionRequestDto request,
        Guid? traceId = null,
        CancellationToken ct = default);

    Task CloseSessionAsync(string sessionId);
}
