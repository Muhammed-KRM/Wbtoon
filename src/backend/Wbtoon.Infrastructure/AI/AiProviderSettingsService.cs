using System.Diagnostics;
using System.Net.Http.Headers;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Wbtoon.Application.Interfaces;
using Wbtoon.Application.Validators;
using Wbtoon.Domain.Entities;
using Wbtoon.Domain.Enums;
using Wbtoon.Infrastructure.Persistence;

namespace Wbtoon.Infrastructure.AI;

public interface IAiProviderConfigStore
{
    Task<AiProviderConfig?> GetByUserIdAsync(Guid userId, CancellationToken ct);
    Task UpsertAsync(AiProviderConfig config, CancellationToken ct);
}

public sealed class AiProviderSettingsService : IAiProviderSettingsService
{
    private const string ProtectorPurpose = "Wbtoon.AiProviderSettings.v1";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private readonly IAiProviderConfigStore _store;
    private readonly IDataProtector _protector;
    private readonly IMemoryCache _cache;
    private readonly IConfiguration _configuration;
    private readonly IHttpClientFactory _httpClientFactory;
    private readonly IDiagnosticTracer _tracer;

    [ActivatorUtilitiesConstructor]
    public AiProviderSettingsService(
        AppDbContext db, IDataProtectionProvider dataProtection, IMemoryCache cache,
        IConfiguration configuration, IHttpClientFactory httpClientFactory, IDiagnosticTracer tracer)
        : this(new EfAiProviderConfigStore(db), dataProtection, cache, configuration, httpClientFactory, tracer)
    {
    }

    public AiProviderSettingsService(
        IAiProviderConfigStore store, IDataProtectionProvider dataProtection, IMemoryCache cache,
        IConfiguration configuration, IHttpClientFactory httpClientFactory, IDiagnosticTracer tracer)
    {
        _store = store;
        _protector = dataProtection.CreateProtector(ProtectorPurpose);
        _cache = cache;
        _configuration = configuration;
        _httpClientFactory = httpClientFactory;
        _tracer = tracer;
    }

    public async Task<AiProviderSettingsResponseDto> GetSettingsAsync(Guid userId, CancellationToken ct = default) =>
        ModelCatalogRegistry.ToMaskedDto(await LoadOrSeedSettingsAsync(userId, ct));

    public async Task<AiProviderSettingsResponseDto> UpdateSettingsAsync(
        Guid userId, UpdateAiProviderSettingsRequest request, CancellationToken ct = default)
    {
        var current = await LoadOrSeedSettingsAsync(userId, ct);
        var incomingProviders = new Dictionary<string, ProviderEndpointUpdateDto>(request.Providers, StringComparer.OrdinalIgnoreCase);
        var updated = new StoredAiProviderSettings
        {
            AllowFallbackToSecondaryProvider = request.AllowFallbackToSecondaryProvider,
            UpdatedAt = DateTimeOffset.UtcNow
        };

        foreach (var provider in AiProviderNames.All)
        {
            current.Providers.TryGetValue(provider, out var prev);
            updated.Providers[provider] = incomingProviders.TryGetValue(provider, out var incoming)
                ? new StoredProviderEndpoint
                {
                    BaseUrl = incoming.BaseUrl.Trim(),
                    ApiKey = ResolveUpdatedApiKey(prev?.ApiKey, incoming.ApiKey, incoming.ClearApiKey),
                    IsEnabled = incoming.IsEnabled
                }
                : prev is not null
                    ? new StoredProviderEndpoint { BaseUrl = prev.BaseUrl, ApiKey = prev.ApiKey, IsEnabled = prev.IsEnabled }
                    : new StoredProviderEndpoint { BaseUrl = ModelCatalogRegistry.GetDefaultBaseUrl(provider), IsEnabled = false };
        }

        var defaultStages = ModelCatalogRegistry.CreateDefaultStages();
        foreach (var stage in Enum.GetValues<PipelineStageType>())
        {
            if (request.Stages.TryGetValue(stage, out var incomingStage))
            {
                updated.Stages[stage] = incomingStage with
                {
                    Stage = stage,
                    Provider = AiProviderNames.Normalize(incomingStage.Provider),
                    SecondaryProvider = string.IsNullOrWhiteSpace(incomingStage.SecondaryProvider)
                        ? null
                        : AiProviderNames.Normalize(incomingStage.SecondaryProvider)
                };
            }
            else
            {
                updated.Stages[stage] = current.Stages.TryGetValue(stage, out var prevStage)
                    ? prevStage
                    : defaultStages[stage];
            }
        }

        await PersistSettingsAsync(userId, updated, ct);
        return ModelCatalogRegistry.ToMaskedDto(updated);
    }

    public async Task<ResolvedStageRuntime> ResolveStageAsync(
        Guid userId,
        PipelineStageType stage,
        CancellationToken ct = default)
    {
        var settings = await LoadOrSeedSettingsAsync(userId, ct);
        if (!settings.Stages.TryGetValue(stage, out var assignment))
            assignment = ModelCatalogRegistry.CreateDefaultStages()[stage];

        settings.Providers.TryGetValue(assignment.Provider, out var primary);
        var baseUrl = !string.IsNullOrWhiteSpace(primary?.BaseUrl)
            ? primary.BaseUrl
            : ModelCatalogRegistry.GetDefaultBaseUrl(assignment.Provider);

        string? secondaryBaseUrl = null;
        string? secondaryApiKey = null;
        if (!string.IsNullOrWhiteSpace(assignment.SecondaryProvider) &&
            settings.Providers.TryGetValue(assignment.SecondaryProvider, out var secondary))
        {
            secondaryBaseUrl = !string.IsNullOrWhiteSpace(secondary.BaseUrl)
                ? secondary.BaseUrl
                : ModelCatalogRegistry.GetDefaultBaseUrl(assignment.SecondaryProvider);
            secondaryApiKey = secondary.ApiKey;
        }

        return new ResolvedStageRuntime(
            stage,
            assignment.Provider,
            assignment.ModelId,
            baseUrl,
            primary?.ApiKey,
            assignment.SecondaryProvider,
            assignment.SecondaryModelId,
            secondaryBaseUrl,
            secondaryApiKey,
            settings.AllowFallbackToSecondaryProvider,
            assignment.Temperature,
            assignment.MaxTokens);
    }

    public async Task<ProviderModelsResponseDto> GetAvailableModelsAsync(
        Guid userId,
        string? provider,
        Guid? traceId = null,
        CancellationToken ct = default)
    {
        var normalized = AiProviderNames.IsKnown(provider)
            ? AiProviderNames.Normalize(provider!)
            : AiProviderNames.Antigravity;

        var settings = await LoadOrSeedSettingsAsync(userId, ct);
        settings.Providers.TryGetValue(normalized, out var endpoint);
        var fallback = ModelCatalogRegistry.GetModelsForProvider(normalized);

        if (!AiProviderSettingsValidator.IsValidHttpUrl(endpoint?.BaseUrl))
            return new ProviderModelsResponseDto(normalized, false, "No valid BaseUrl configured; using verified catalog.", fallback);

        var probe = await ExecuteProbeGetAsync(
            normalized, endpoint!.BaseUrl, endpoint.ApiKey, "*", TimeSpan.FromSeconds(5),
            "AiSettings.ProbeModels", traceId, ct);

        if (!probe.Success)
            return new ProviderModelsResponseDto(normalized, false, probe.Message, fallback);

        var probed = ModelCatalogRegistry.ParseModelsResponse(probe.Body, normalized, fallback);
        return probed.Count > 0
            ? new ProviderModelsResponseDto(normalized, true, null, probed)
            : new ProviderModelsResponseDto(normalized, false, "Live probe returned 0 models; using catalog.", fallback);
    }

    public async Task<ProviderTestResultDto> TestConnectionAsync(
        Guid userId,
        ProviderTestRequestDto request,
        Guid? traceId = null,
        CancellationToken ct = default)
    {
        var normalized = AiProviderNames.Normalize(request.Provider);
        var settings = await LoadOrSeedSettingsAsync(userId, ct);
        settings.Providers.TryGetValue(normalized, out var stored);

        var baseUrl = !string.IsNullOrWhiteSpace(request.BaseUrl) ? request.BaseUrl.Trim() : stored?.BaseUrl ?? string.Empty;
        if (!AiProviderSettingsValidator.IsValidHttpUrl(baseUrl))
            return new ProviderTestResultDto(normalized, baseUrl, false, 0, 0, "InvalidUrl", "BaseUrl must be a valid http/https URL.");

        var apiKey = ResolveUpdatedApiKey(stored?.ApiKey, request.ApiKey, clearApiKey: false);
        var probe = await ExecuteProbeGetAsync(
            normalized, baseUrl, apiKey, request.ModelId ?? "*", TimeSpan.FromSeconds(10),
            "AiSettings.TestConnection", traceId, ct);

        return new ProviderTestResultDto(
            normalized,
            probe.TestedUrl,
            probe.Success,
            probe.StatusCode,
            probe.LatencyMs,
            probe.Status,
            probe.Message);
    }

    private async Task<ProbeResult> ExecuteProbeGetAsync(
        string provider,
        string baseUrl,
        string? apiKey,
        string modelId,
        TimeSpan timeout,
        string operationName,
        Guid? traceId,
        CancellationToken ct)
    {
        var testUrl = $"{baseUrl.TrimEnd('/')}/models";
        var effectiveTrace = traceId ?? _tracer.StartTrace(operationName);
        var sw = Stopwatch.StartNew();

        try
        {
            using var timeoutCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeoutCts.CancelAfter(timeout);

            var client = _httpClientFactory.CreateClient("AiProviderProbe");
            using var httpReq = new HttpRequestMessage(HttpMethod.Get, testUrl);
            if (!string.IsNullOrWhiteSpace(apiKey))
                httpReq.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);

            using var resp = await client.SendAsync(httpReq, timeoutCts.Token);
            var body = await resp.Content.ReadAsStringAsync(timeoutCts.Token);
            sw.Stop();

            _tracer.RecordExternalApiCall(new ExternalApiCallRecord(
                effectiveTrace, provider, testUrl, modelId, (int)resp.StatusCode, (int)sw.ElapsedMilliseconds, 0,
                resp.IsSuccessStatusCode ? null : body[..Math.Min(body.Length, 250)]));

            var status = resp.IsSuccessStatusCode ? "Connected" : resp.StatusCode.ToString();
            var message = resp.IsSuccessStatusCode ? "Endpoint reachable." : $"HTTP {(int)resp.StatusCode} {resp.ReasonPhrase}";
            return new ProbeResult(testUrl, resp.IsSuccessStatusCode, (int)resp.StatusCode, (int)sw.ElapsedMilliseconds, status, message, body);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            sw.Stop();
            _tracer.RecordExternalApiCall(new ExternalApiCallRecord(
                effectiveTrace, provider, testUrl, modelId, 408, (int)sw.ElapsedMilliseconds, 0, $"Probe timed out after {(int)timeout.TotalSeconds}s."));
            return new ProbeResult(testUrl, false, 408, (int)sw.ElapsedMilliseconds, "Timeout", $"Probe timed out after {(int)timeout.TotalSeconds} seconds.", string.Empty);
        }
        catch (Exception ex)
        {
            sw.Stop();
            _tracer.RecordExternalApiCall(new ExternalApiCallRecord(
                effectiveTrace, provider, testUrl, modelId, 0, (int)sw.ElapsedMilliseconds, 0, ex.Message));
            return new ProbeResult(testUrl, false, 0, (int)sw.ElapsedMilliseconds, "Error", ex.Message, string.Empty);
        }
        finally
        {
            if (!traceId.HasValue)
                _tracer.CompleteTrace(effectiveTrace, "Success", sw.ElapsedMilliseconds);
        }
    }

    private async Task<StoredAiProviderSettings> LoadOrSeedSettingsAsync(Guid userId, CancellationToken ct)
    {
        var cacheKey = GetCacheKey(userId);
        if (_cache.TryGetValue<StoredAiProviderSettings>(cacheKey, out var cached) && cached is not null)
            return cached;

        var entity = await _store.GetByUserIdAsync(userId, ct);
        if (entity is not null && !string.IsNullOrWhiteSpace(entity.SettingsEncryptedJson) && entity.SettingsEncryptedJson != "{}")
        {
            try
            {
                var plainJson = _protector.Unprotect(entity.SettingsEncryptedJson);
                var parsed = JsonSerializer.Deserialize<StoredAiProviderSettings>(plainJson, JsonOptions);
                if (parsed is not null)
                {
                    ModelCatalogRegistry.EnsureCompleteness(parsed);
                    _cache.Set(cacheKey, parsed, TimeSpan.FromMinutes(10));
                    return parsed;
                }
            }
            catch
            {
                // Fall back to seeded defaults if stored payload cannot be decrypted
            }
        }

        var seeded = ModelCatalogRegistry.CreateSeededDefaults(_configuration);
        await PersistSettingsAsync(userId, seeded, ct);
        return seeded;
    }

    private async Task PersistSettingsAsync(Guid userId, StoredAiProviderSettings settings, CancellationToken ct)
    {
        var plainJson = JsonSerializer.Serialize(settings, JsonOptions);
        await _store.UpsertAsync(new AiProviderConfig
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            SettingsEncryptedJson = _protector.Protect(plainJson),
            UpdatedAt = settings.UpdatedAt
        }, ct);

        _cache.Set(GetCacheKey(userId), settings, TimeSpan.FromMinutes(10));
    }

    private static string? ResolveUpdatedApiKey(string? existingKey, string? incomingKey, bool clearApiKey)
    {
        if (clearApiKey)
            return null;
        if (string.IsNullOrWhiteSpace(incomingKey))
            return existingKey;

        var trimmed = incomingKey.Trim();
        return trimmed.StartsWith("****", StringComparison.Ordinal) ? existingKey : trimmed;
    }

    private static string GetCacheKey(Guid userId) => $"ai-settings:{userId:N}";

    private sealed record ProbeResult(string TestedUrl, bool Success, int StatusCode, int LatencyMs, string Status, string? Message, string Body);
}
