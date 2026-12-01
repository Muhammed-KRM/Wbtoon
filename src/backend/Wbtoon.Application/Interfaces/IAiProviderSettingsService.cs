using Wbtoon.Domain.Enums;

namespace Wbtoon.Application.Interfaces;

public static class AiProviderNames
{
    public const string Antigravity = "antigravity";
    public const string Gemini = "gemini";
    public const string OpenRouter = "openrouter";
    public const string OpenAi = "openai";
    public const string DeepSeek = "deepseek";
    public const string Qwen = "qwen";
    public const string Ollama = "ollama";
    public const string Custom = "custom";

    public static readonly IReadOnlyList<string> All =
    [
        Antigravity,
        Gemini,
        OpenRouter,
        OpenAi,
        DeepSeek,
        Qwen,
        Ollama,
        Custom
    ];

    public static bool IsKnown(string? provider) =>
        !string.IsNullOrWhiteSpace(provider) &&
        All.Contains(provider.Trim(), StringComparer.OrdinalIgnoreCase);

    public static string Normalize(string provider) =>
        provider.Trim().ToLowerInvariant();
}

public sealed record ProviderEndpointDto(
    string Provider,
    string BaseUrl,
    string? MaskedApiKey,
    bool HasApiKey,
    bool IsEnabled);

public sealed record ProviderEndpointUpdateDto(
    string Provider,
    string BaseUrl,
    string? ApiKey = null,
    bool ClearApiKey = false,
    bool IsEnabled = true);

public sealed record StageModelAssignmentDto(
    PipelineStageType Stage,
    string Provider,
    string ModelId,
    string? SecondaryProvider = null,
    string? SecondaryModelId = null,
    double? Temperature = null,
    int? MaxTokens = null);

public sealed record AiProviderSettingsResponseDto(
    bool AllowFallbackToSecondaryProvider,
    IReadOnlyDictionary<string, ProviderEndpointDto> Providers,
    IReadOnlyDictionary<PipelineStageType, StageModelAssignmentDto> Stages,
    DateTimeOffset UpdatedAt);

public sealed record UpdateAiProviderSettingsRequest(
    bool AllowFallbackToSecondaryProvider,
    Dictionary<string, ProviderEndpointUpdateDto> Providers,
    Dictionary<PipelineStageType, StageModelAssignmentDto> Stages);

public sealed record ModelCatalogEntryDto(
    string ModelId,
    string DisplayName,
    string Provider,
    string Category,
    bool IsDefault,
    bool IsLiveProbed = false);

public sealed record ProviderModelsResponseDto(
    string Provider,
    bool ProbedLive,
    string? ProbeWarning,
    IReadOnlyList<ModelCatalogEntryDto> Models);

public sealed record ProviderTestRequestDto(
    string Provider,
    string? BaseUrl = null,
    string? ApiKey = null,
    string? ModelId = null);

public sealed record ProviderTestResultDto(
    string Provider,
    string TestedUrl,
    bool Success,
    int HttpStatusCode,
    int LatencyMs,
    string Status,
    string? Message = null);

public sealed record ResolvedStageRuntime(
    PipelineStageType Stage,
    string Provider,
    string ModelId,
    string BaseUrl,
    string? ApiKey,
    string? SecondaryProvider,
    string? SecondaryModelId,
    string? SecondaryBaseUrl,
    string? SecondaryApiKey,
    bool AllowFallbackToSecondaryProvider,
    double? Temperature,
    int? MaxTokens);

public interface IAiProviderSettingsService
{
    public static readonly Guid DefaultUserId = Guid.Parse("00000000-0000-0000-0000-000000000001");

    Task<AiProviderSettingsResponseDto> GetSettingsAsync(Guid userId, CancellationToken ct = default);
    Task<AiProviderSettingsResponseDto> UpdateSettingsAsync(Guid userId, UpdateAiProviderSettingsRequest request, CancellationToken ct = default);
    Task<ResolvedStageRuntime> ResolveStageAsync(Guid userId, PipelineStageType stage, CancellationToken ct = default);
    Task<ProviderModelsResponseDto> GetAvailableModelsAsync(Guid userId, string? provider, Guid? traceId = null, CancellationToken ct = default);
    Task<ProviderTestResultDto> TestConnectionAsync(Guid userId, ProviderTestRequestDto request, Guid? traceId = null, CancellationToken ct = default);
}
