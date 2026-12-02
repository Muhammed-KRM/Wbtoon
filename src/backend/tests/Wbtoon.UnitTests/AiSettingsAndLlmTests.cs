using System.Net;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using Wbtoon.Application.Interfaces;
using Wbtoon.Application.Validators;
using Wbtoon.Domain.Entities;
using Wbtoon.Domain.Enums;
using Wbtoon.Infrastructure.AI;

namespace Wbtoon.UnitTests;

public sealed class AiSettingsAndLlmTests
{
    [Fact]
    public async Task SettingsService_EncryptsApiKeysAndReturnsMaskedGetDto()
    {
        var store = new InMemoryAiProviderConfigStore();
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ANTIGRAVITY_PROXY_URL"] = "http://127.0.0.1:8045/v1",
                ["ANTIGRAVITY_PROXY_KEY"] = "sk-seed-proxy-key-9876"
            })
            .Build();

        var service = CreateSettingsService(store, config, new StubHttpMessageHandler((_, _) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK))));

        var userId = Guid.NewGuid();
        var seeded = await service.GetSettingsAsync(userId);

        Assert.False(seeded.AllowFallbackToSecondaryProvider);
        Assert.Equal(ModelCatalogRegistry.DefaultLlmModelId, seeded.Stages[PipelineStageType.LiveLlm].ModelId);
        Assert.True(seeded.Providers[AiProviderNames.Antigravity].HasApiKey);
        Assert.Equal("****9876", seeded.Providers[AiProviderNames.Antigravity].MaskedApiKey);

        const string rawSecret = "sk-live-supersecret-token-2615";
        var update = new UpdateAiProviderSettingsRequest(
            AllowFallbackToSecondaryProvider: false,
            Providers: new Dictionary<string, ProviderEndpointUpdateDto>
            {
                [AiProviderNames.OpenAi] = new(AiProviderNames.OpenAi, "https://api.openai.com/v1", rawSecret, IsEnabled: true)
            },
            Stages: new Dictionary<PipelineStageType, StageModelAssignmentDto>
            {
                [PipelineStageType.StudioLlm] = new(PipelineStageType.StudioLlm, AiProviderNames.OpenAi, "gpt-6-luna")
            });

        var updatedDto = await service.UpdateSettingsAsync(userId, update);
        var fetchedDto = await service.GetSettingsAsync(userId);

        var storedEntity = await store.GetByUserIdAsync(userId, CancellationToken.None);
        Assert.NotNull(storedEntity);
        Assert.DoesNotContain(rawSecret, storedEntity!.SettingsEncryptedJson);

        Assert.Equal("****2615", updatedDto.Providers[AiProviderNames.OpenAi].MaskedApiKey);
        Assert.Equal("****2615", fetchedDto.Providers[AiProviderNames.OpenAi].MaskedApiKey);
        Assert.True(fetchedDto.Providers[AiProviderNames.OpenAi].HasApiKey);

        var serializedGet = JsonSerializer.Serialize(fetchedDto);
        Assert.DoesNotContain("sk-live", serializedGet);
        Assert.DoesNotContain("sk-seed", serializedGet);
    }

    [Fact]
    public void StripReasoningAndJsonFences_RemovesThinkThoughtAndMarkdownFences()
    {
        const string raw = """
            <think>
            Let me analyze the Korean honorifics first.
            </think>
            <thought>Checking glossary consistency...</thought>
            ```json
            {"translations":[{"id":"b1","translatedText":"Merhaba!"}]}
            ```
            """;

        var cleaned = UnifiedLlmClient.StripReasoningAndJsonFences(raw);

        Assert.DoesNotContain("<think>", cleaned);
        Assert.DoesNotContain("<thought>", cleaned);
        Assert.DoesNotContain("```", cleaned);
        Assert.Equal("""{"translations":[{"id":"b1","translatedText":"Merhaba!"}]}""", cleaned);
    }

    [Fact]
    public async Task UnifiedLlmClient_CleanStructuredJsonTranslation_RecordsTracerAndReturnsOrderedBlocks()
    {
        var tracer = new SpyDiagnosticTracer();
        var handler = new StubHttpMessageHandler((_, _) =>
        {
            var body = JsonSerializer.Serialize(new
            {
                choices = new[]
                {
                    new
                    {
                        finish_reason = "stop",
                        message = new
                        {
                            content = "<think>ok</think>```json\n{\"translations\":[{\"id\":\"1\",\"translatedText\":\"Dur!\"},{\"id\":\"2\",\"translatedText\":\"Kraliyet Muhafizi\"}]}\n```"
                        }
                    }
                },
                usage = new { prompt_tokens = 110, completion_tokens = 32 }
            });
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(body, Encoding.UTF8, "application/json")
            });
        });

        var settingsService = CreateSettingsService(new InMemoryAiProviderConfigStore(), new ConfigurationBuilder().Build(), handler);
        var client = new UnifiedLlmClient(settingsService, new StubHttpClientFactory(handler), tracer);

        var result = await client.TranslateBatchAsync(new LlmTranslationRequest(
            Guid.NewGuid(),
            Guid.NewGuid(),
            PipelineStageType.StudioLlm,
            [new("1", "멈춰!", "ko"), new("2", "왕실 근위대", "ko")],
            "tr",
            new Dictionary<string, string> { ["왕실 근위대"] = "Kraliyet Muhafizi" }));

        Assert.Equal(2, result.Blocks.Count);
        Assert.Equal("Dur!", result.Blocks[0].TranslatedText);
        Assert.Equal("Kraliyet Muhafizi", result.Blocks[1].TranslatedText);
        Assert.False(result.RetriedWithoutOptionalParams);
        Assert.Single(tracer.ExternalApiCalls);
        Assert.Equal(200, tracer.ExternalApiCalls[0].HttpStatusCode);
        Assert.Single(tracer.Steps);
    }

    [Fact]
    public async Task UnifiedLlmClient_RetriesWithoutTemperatureAndMaxTokens_OnHttp400()
    {
        var tracer = new SpyDiagnosticTracer();
        var capturedBodies = new List<string>();
        var callCount = 0;

        var handler = new StubHttpMessageHandler(async (req, _) =>
        {
            var reqJson = await req.Content!.ReadAsStringAsync();
            capturedBodies.Add(reqJson);
            callCount++;

            if (callCount == 1)
            {
                return new HttpResponseMessage(HttpStatusCode.BadRequest)
                {
                    Content = new StringContent("{\"error\":\"Unsupported parameter: temperature and max_tokens\"}", Encoding.UTF8, "application/json")
                };
            }

            var okBody = JsonSerializer.Serialize(new
            {
                choices = new[]
                {
                    new { finish_reason = "stop", message = new { content = "{\"translations\":[{\"id\":\"b1\",\"translatedText\":\"Selam\"}]}" } }
                },
                usage = new { prompt_tokens = 50, completion_tokens = 15 }
            });
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(okBody, Encoding.UTF8, "application/json")
            };
        });

        var settingsService = CreateSettingsService(new InMemoryAiProviderConfigStore(), new ConfigurationBuilder().Build(), handler);
        var client = new UnifiedLlmClient(settingsService, new StubHttpClientFactory(handler), tracer);

        var result = await client.TranslateBatchAsync(new LlmTranslationRequest(
            Guid.NewGuid(),
            Guid.NewGuid(),
            PipelineStageType.LiveLlm,
            [new("b1", "안녕", "ko")]));

        Assert.True(result.RetriedWithoutOptionalParams);
        Assert.Equal("Selam", result.Blocks[0].TranslatedText);
        Assert.Equal(2, capturedBodies.Count);
        Assert.Contains("\"temperature\"", capturedBodies[0]);
        Assert.Contains("\"max_tokens\"", capturedBodies[0]);
        Assert.DoesNotContain("\"temperature\"", capturedBodies[1]);
        Assert.DoesNotContain("\"max_tokens\"", capturedBodies[1]);

        Assert.Equal(2, tracer.ExternalApiCalls.Count);
        Assert.Equal(400, tracer.ExternalApiCalls[0].HttpStatusCode);
        Assert.Equal(0, tracer.ExternalApiCalls[0].RetryAttempt);
        Assert.Equal(200, tracer.ExternalApiCalls[1].HttpStatusCode);
        Assert.Equal(1, tracer.ExternalApiCalls[1].RetryAttempt);
    }

    [Fact]
    public async Task UnifiedLlmClient_HandlesFinishReasonLength_AndRespectsFallbackFlag()
    {
        var tracer = new SpyDiagnosticTracer();
        var handler = new StubHttpMessageHandler((_, _) =>
        {
            var body = JsonSerializer.Serialize(new
            {
                choices = new[]
                {
                    new { finish_reason = "length", message = new { content = "{\"translations\":[{\"id\":\"1\",\"translatedText\":\"Partial" } }
                }
            });
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(body, Encoding.UTF8, "application/json")
            });
        });

        var settingsService = CreateSettingsService(new InMemoryAiProviderConfigStore(), new ConfigurationBuilder().Build(), handler);
        var client = new UnifiedLlmClient(settingsService, new StubHttpClientFactory(handler), tracer);

        var ex = await Assert.ThrowsAsync<InvalidOperationException>(() =>
            client.TranslateBatchAsync(new LlmTranslationRequest(
                Guid.NewGuid(),
                Guid.NewGuid(),
                PipelineStageType.StudioLlm,
                [new("1", "테스트", "ko")])));

        Assert.Contains("length", ex.Message, StringComparison.OrdinalIgnoreCase);
        Assert.Single(tracer.ExternalApiCalls);
    }

    [Theory]
    [InlineData("http://127.0.0.1:8045/v1\r\nX-Injected: bad")]
    [InlineData("http://127.0.0.1:8045/v1\nBadHeader: 1")]
    [InlineData("http://invalid host/v1")]
    [InlineData("ftp://example.com/v1")]
    [InlineData("not-a-url")]
    public void AiProviderSettingsValidator_RejectsInvalidUrlsAndCrlfInjection(string badUrl)
    {
        var validator = new AiProviderSettingsValidator();
        var req = new UpdateAiProviderSettingsRequest(
            AllowFallbackToSecondaryProvider: false,
            Providers: new Dictionary<string, ProviderEndpointUpdateDto>
            {
                [AiProviderNames.Antigravity] = new(AiProviderNames.Antigravity, badUrl, IsEnabled: true)
            },
            Stages: ModelCatalogRegistry.CreateDefaultStages());

        var result = validator.Validate(req);

        Assert.False(result.IsValid);
        Assert.False(AiProviderSettingsValidator.IsValidHttpUrl(badUrl));
    }

    [Fact]
    public void AiProviderSettingsValidator_AcceptsValidHttpAndHttpsUrls()
    {
        var validator = new AiProviderSettingsValidator();
        var req = new UpdateAiProviderSettingsRequest(
            AllowFallbackToSecondaryProvider: false,
            Providers: new Dictionary<string, ProviderEndpointUpdateDto>
            {
                [AiProviderNames.Antigravity] = new(AiProviderNames.Antigravity, "http://127.0.0.1:8045/v1", IsEnabled: true),
                [AiProviderNames.OpenAi] = new(AiProviderNames.OpenAi, "https://api.openai.com/v1", IsEnabled: true)
            },
            Stages: ModelCatalogRegistry.CreateDefaultStages());

        var result = validator.Validate(req);
        Assert.True(result.IsValid);
    }

    [Fact]
    public async Task UnifiedLlmClient_FallsBackWhenPrimaryReturnsEmptyTranslations_AndParsesAlternateKeys()
    {
        var tracer = new SpyDiagnosticTracer();
        var callCount = 0;

        var handler = new StubHttpMessageHandler((_, _) =>
        {
            callCount++;
            var content = callCount == 1
                ? """{"translations":[]}"""
                : """{"translations":[{"id":"b1","t":"Merhaba!"}]}""";

            var body = JsonSerializer.Serialize(new
            {
                choices = new[]
                {
                    new
                    {
                        finish_reason = "stop",
                        message = new { content }
                    }
                },
                usage = new { prompt_tokens = 20, completion_tokens = 10 }
            });
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(body, Encoding.UTF8, "application/json")
            });
        });

        var settingsService = CreateSettingsService(new InMemoryAiProviderConfigStore(), new ConfigurationBuilder().Build(), handler);
        var userId = Guid.NewGuid();
        var seeded = await settingsService.GetSettingsAsync(userId);
        var stages = seeded.Stages.ToDictionary(
            kv => kv.Key,
            kv => kv.Key == PipelineStageType.LiveLlm
                ? kv.Value with { Provider = AiProviderNames.Antigravity, ModelId = "primary-fast", SecondaryProvider = AiProviderNames.Antigravity, SecondaryModelId = "backup-sonnet" }
                : kv.Value);
        await settingsService.UpdateSettingsAsync(userId, new UpdateAiProviderSettingsRequest(true, new Dictionary<string, ProviderEndpointUpdateDto>(), stages));

        var client = new UnifiedLlmClient(settingsService, new StubHttpClientFactory(handler), tracer);
        var result = await client.TranslateBatchAsync(new LlmTranslationRequest(
            userId, Guid.NewGuid(), PipelineStageType.LiveLlm, [new("b1", "Hello!", "en")], "tr"));

        Assert.Equal(2, callCount);
        Assert.True(result.UsedFallbackProvider);
        Assert.Equal("backup-sonnet", result.ModelUsed);
        Assert.Single(result.Blocks);
        Assert.Equal("Merhaba!", result.Blocks[0].TranslatedText);
    }

    private static AiProviderSettingsService CreateSettingsService(
        IAiProviderConfigStore store,
        IConfiguration config,
        HttpMessageHandler handler) =>
        new(
            store,
            new EphemeralDataProtectionProvider(),
            new MemoryCache(new MemoryCacheOptions()),
            config,
            new StubHttpClientFactory(handler),
            new SpyDiagnosticTracer());

    private sealed class InMemoryAiProviderConfigStore : IAiProviderConfigStore
    {
        private readonly Dictionary<Guid, AiProviderConfig> _items = new();

        public Task<AiProviderConfig?> GetByUserIdAsync(Guid userId, CancellationToken ct) =>
            Task.FromResult(_items.TryGetValue(userId, out var cfg) ? cfg : null);

        public Task UpsertAsync(AiProviderConfig config, CancellationToken ct)
        {
            _items[config.UserId] = config;
            return Task.CompletedTask;
        }
    }

    private sealed class StubHttpClientFactory(HttpMessageHandler handler) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(handler, disposeHandler: false);
    }

    private sealed class StubHttpMessageHandler(
        Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> responder) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            responder(request, cancellationToken);
    }

    private sealed class SpyDiagnosticTracer : IDiagnosticTracer
    {
        public List<FunctionStepRecord> Steps { get; } = [];
        public List<ExternalApiCallRecord> ExternalApiCalls { get; } = [];
        public List<ExceptionRecord> Exceptions { get; } = [];

        public Guid StartTrace(string operationName, string clientPlatform = "api", Guid? userId = null, string? correlationId = null) =>
            Guid.NewGuid();

        public void CompleteTrace(Guid traceId, string finalStatus, long totalDurationMs) { }
        public void RecordStep(FunctionStepRecord step) => Steps.Add(step);
        public void RecordStageTelemetry(StageTelemetryRecord telemetry) { }
        public void RecordExternalApiCall(ExternalApiCallRecord apiCall) => ExternalApiCalls.Add(apiCall);
        public void RecordException(ExceptionRecord exception) => Exceptions.Add(exception);
    }
}
