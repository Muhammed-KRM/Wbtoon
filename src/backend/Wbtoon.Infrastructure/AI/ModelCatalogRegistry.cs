using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Wbtoon.Application.Interfaces;
using Wbtoon.Domain.Entities;
using Wbtoon.Domain.Enums;
using Wbtoon.Infrastructure.Persistence;

namespace Wbtoon.Infrastructure.AI;

internal sealed class EfAiProviderConfigStore(AppDbContext db) : IAiProviderConfigStore
{
    public Task<AiProviderConfig?> GetByUserIdAsync(Guid userId, CancellationToken ct) =>
        db.AiProviderConfigs.AsNoTracking().FirstOrDefaultAsync(x => x.UserId == userId, ct);

    public async Task UpsertAsync(AiProviderConfig config, CancellationToken ct)
    {
        if (!await db.Users.AnyAsync(u => u.Id == config.UserId, ct))
        {
            db.Users.Add(new User
            {
                Id = config.UserId,
                Email = $"user-{config.UserId:N}@wbtoon.local",
                DisplayName = "Wbtoon User",
                PreferredTargetLang = "tr"
            });
        }

        var existing = await db.AiProviderConfigs.FirstOrDefaultAsync(x => x.UserId == config.UserId, ct);
        if (existing is null)
            db.AiProviderConfigs.Add(config);
        else
        {
            existing.SettingsEncryptedJson = config.SettingsEncryptedJson;
            existing.UpdatedAt = config.UpdatedAt;
        }

        await db.SaveChangesAsync(ct);
    }
}

internal sealed class StoredProviderEndpoint
{
    public string BaseUrl { get; set; } = string.Empty;
    public string? ApiKey { get; set; }
    public bool IsEnabled { get; set; }
}

internal sealed class StoredAiProviderSettings
{
    public bool AllowFallbackToSecondaryProvider { get; set; }
    public Dictionary<string, StoredProviderEndpoint> Providers { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    public Dictionary<PipelineStageType, StageModelAssignmentDto> Stages { get; set; } = new();
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public static class ModelCatalogRegistry
{
    public const string DefaultLlmModelId = "gemini-3.8-flash-tiered";

    private static readonly IReadOnlyDictionary<string, string> DefaultBaseUrls =
        new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            [AiProviderNames.Antigravity] = "http://127.0.0.1:8045/v1",
            [AiProviderNames.Gemini] = "https://generativelanguage.googleapis.com/v1beta/openai",
            [AiProviderNames.OpenRouter] = "https://openrouter.ai/api/v1",
            [AiProviderNames.OpenAi] = "https://api.openai.com/v1",
            [AiProviderNames.DeepSeek] = "https://api.deepseek.com/v1",
            [AiProviderNames.Qwen] = "https://dashscope.aliyuncs.com/compatible-mode/v1",
            [AiProviderNames.Ollama] = "http://127.0.0.1:11434/v1",
            [AiProviderNames.Custom] = string.Empty
        };

    private static readonly IReadOnlyList<ModelCatalogEntryDto> VerifiedCatalog =
    [
        new("gemini-3.8-flash-tiered", "Gemini 3.8 Flash Tiered", AiProviderNames.Gemini, "Llm", IsDefault: true),
        new("gemini-3.5-flash-lite", "Gemini 3.5 Flash Lite", AiProviderNames.Gemini, "Llm", IsDefault: false),
        new("claude-sonnet-5-5-medium", "Claude Sonnet 5.5 Medium", AiProviderNames.Antigravity, "Llm", IsDefault: false),
        new("claude-opus-5-5-medium", "Claude Opus 5.5 Medium", AiProviderNames.Antigravity, "Llm", IsDefault: false),
        new("gemini-4-hydrogen", "Gemini 4 Hydrogen", AiProviderNames.Gemini, "Llm", IsDefault: false),
        new("gemini-4-neon", "Gemini 4 Neon", AiProviderNames.Gemini, "Llm", IsDefault: false),
        new("gemini-4-argon-medium", "Gemini 4 Argon Medium", AiProviderNames.Gemini, "Llm", IsDefault: false),
        new("deepseek-v4.1-flash", "DeepSeek V4.1 Flash", AiProviderNames.DeepSeek, "Llm", IsDefault: false),
        new("qwen3.8-flash", "Qwen 3.8 Flash", AiProviderNames.Qwen, "Llm", IsDefault: false),
        new("gpt-6-luna", "GPT-6 Luna", AiProviderNames.OpenAi, "Llm", IsDefault: false),
        new("translategemma:4b", "TranslateGemma 4B", AiProviderNames.Ollama, "Llm", IsDefault: false),
        new("translategemma:12b", "TranslateGemma 12B", AiProviderNames.Ollama, "Llm", IsDefault: false),
        new("yolo26+ctd", "YOLO26 + CTD Bubble Detector", AiProviderNames.Custom, "Detect", IsDefault: true),
        new("paddleocr-vl-1.6", "PaddleOCR-VL 1.6", AiProviderNames.Custom, "Ocr", IsDefault: true),
        new("glm-ocr", "GLM-OCR", AiProviderNames.Custom, "Ocr", IsDefault: false),
        new("manga-ocr", "Manga-OCR", AiProviderNames.Custom, "Ocr", IsDefault: false),
        new("lama-manga", "LaMa Manga Inpainter", AiProviderNames.Custom, "Inpaint", IsDefault: true),
        new("flux.1-fill", "FLUX.1 Fill", AiProviderNames.Custom, "Inpaint", IsDefault: false)
    ];

    public static IReadOnlyList<ModelCatalogEntryDto> GetAllModels() => VerifiedCatalog;

    public static string GetDefaultBaseUrl(string provider) =>
        DefaultBaseUrls.TryGetValue(provider, out var url) ? url : string.Empty;

    public static IReadOnlyList<ModelCatalogEntryDto> GetModelsForProvider(string? provider)
    {
        if (string.IsNullOrWhiteSpace(provider))
            return VerifiedCatalog;

        var normalized = AiProviderNames.Normalize(provider);
        if (normalized is AiProviderNames.Antigravity or AiProviderNames.OpenRouter or AiProviderNames.Custom)
            return VerifiedCatalog;

        var matching = VerifiedCatalog
            .Where(m => string.Equals(m.Provider, normalized, StringComparison.OrdinalIgnoreCase))
            .ToList();

        return matching.Count > 0 ? matching : VerifiedCatalog;
    }

    public static Dictionary<PipelineStageType, StageModelAssignmentDto> CreateDefaultStages() => new()
    {
        [PipelineStageType.Detect] = new(PipelineStageType.Detect, AiProviderNames.Antigravity, "yolo26+ctd"),
        [PipelineStageType.Ocr] = new(PipelineStageType.Ocr, AiProviderNames.Antigravity, "paddleocr-vl-1.6"),
        [PipelineStageType.Inpaint] = new(PipelineStageType.Inpaint, AiProviderNames.Antigravity, "lama-manga"),
        [PipelineStageType.LiveLlm] = new(PipelineStageType.LiveLlm, AiProviderNames.Antigravity, DefaultLlmModelId, Temperature: 0.2, MaxTokens: 2048),
        [PipelineStageType.StudioLlm] = new(PipelineStageType.StudioLlm, AiProviderNames.Antigravity, DefaultLlmModelId, Temperature: 0.3, MaxTokens: 4096),
        [PipelineStageType.GlossaryQcLlm] = new(PipelineStageType.GlossaryQcLlm, AiProviderNames.Antigravity, DefaultLlmModelId, Temperature: 0.1, MaxTokens: 4096)
    };

    internal static StoredAiProviderSettings CreateSeededDefaults(IConfiguration configuration)
    {
        var proxyUrl = configuration["ANTIGRAVITY_PROXY_URL"];
        var resolvedProxyUrl = string.IsNullOrWhiteSpace(proxyUrl)
            ? GetDefaultBaseUrl(AiProviderNames.Antigravity)
            : proxyUrl.Trim();
        var proxyKey = configuration["ANTIGRAVITY_PROXY_KEY"];

        var providers = new Dictionary<string, StoredProviderEndpoint>(StringComparer.OrdinalIgnoreCase);
        foreach (var provider in AiProviderNames.All)
        {
            providers[provider] = provider == AiProviderNames.Antigravity
                ? new StoredProviderEndpoint
                {
                    BaseUrl = resolvedProxyUrl,
                    ApiKey = string.IsNullOrWhiteSpace(proxyKey) ? null : proxyKey.Trim(),
                    IsEnabled = true
                }
                : new StoredProviderEndpoint { BaseUrl = GetDefaultBaseUrl(provider), IsEnabled = false };
        }

        return new StoredAiProviderSettings
        {
            AllowFallbackToSecondaryProvider = false,
            Providers = providers,
            Stages = CreateDefaultStages(),
            UpdatedAt = DateTimeOffset.UtcNow
        };
    }

    internal static void EnsureCompleteness(StoredAiProviderSettings settings)
    {
        foreach (var provider in AiProviderNames.All)
        {
            settings.Providers.TryAdd(provider, new StoredProviderEndpoint
            {
                BaseUrl = GetDefaultBaseUrl(provider),
                IsEnabled = provider == AiProviderNames.Antigravity
            });
        }

        foreach (var (stage, def) in CreateDefaultStages())
            settings.Stages.TryAdd(stage, def);
    }

    internal static AiProviderSettingsResponseDto ToMaskedDto(StoredAiProviderSettings settings)
    {
        var providers = new Dictionary<string, ProviderEndpointDto>(StringComparer.OrdinalIgnoreCase);
        foreach (var (name, ep) in settings.Providers)
        {
            providers[name] = new ProviderEndpointDto(
                name,
                ep.BaseUrl,
                MaskApiKey(ep.ApiKey),
                !string.IsNullOrWhiteSpace(ep.ApiKey),
                ep.IsEnabled);
        }

        return new AiProviderSettingsResponseDto(
            settings.AllowFallbackToSecondaryProvider,
            providers,
            new Dictionary<PipelineStageType, StageModelAssignmentDto>(settings.Stages),
            settings.UpdatedAt);
    }

    internal static string? MaskApiKey(string? apiKey)
    {
        if (string.IsNullOrWhiteSpace(apiKey))
            return null;

        var trimmed = apiKey.Trim();
        return trimmed.Length <= 4 ? new string('*', trimmed.Length) : $"****{trimmed[^4..]}";
    }

    internal static IReadOnlyList<ModelCatalogEntryDto> ParseModelsResponse(
        string json,
        string provider,
        IReadOnlyList<ModelCatalogEntryDto> catalog)
    {
        using var doc = JsonDocument.Parse(json);
        var catalogMap = catalog.ToDictionary(m => m.ModelId, StringComparer.OrdinalIgnoreCase);
        var results = new List<ModelCatalogEntryDto>();

        var propName = doc.RootElement.TryGetProperty("data", out var arr) ? "id"
            : doc.RootElement.TryGetProperty("models", out arr) ? "name"
            : null;

        if (propName is null || arr.ValueKind != JsonValueKind.Array)
            return results;

        foreach (var item in arr.EnumerateArray())
        {
            if (!item.TryGetProperty(propName, out var idEl))
                continue;
            var id = idEl.GetString();
            if (string.IsNullOrWhiteSpace(id))
                continue;

            results.Add(catalogMap.TryGetValue(id, out var known)
                ? known with { IsLiveProbed = true }
                : new ModelCatalogEntryDto(id, id, provider, "Llm", false, IsLiveProbed: true));
        }

        return results;
    }
}
