using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Wbtoon.Application.Interfaces;
using Wbtoon.Domain.Enums;

namespace Wbtoon.Infrastructure.AI;

public sealed partial class UnifiedLlmClient(
    IAiProviderSettingsService settingsService,
    IHttpClientFactory httpClientFactory,
    IDiagnosticTracer tracer) : ILlmTranslationClient
{
    private const int MaxBlocksPerChunk = 35;
    private const int MaxConcurrentChunks = 3;
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    [GeneratedRegex(@"<(think|thought)>[\s\S]*?</\1>", RegexOptions.IgnoreCase | RegexOptions.Compiled)]
    private static partial Regex ReasoningBlockRegex();

    [GeneratedRegex(@"^```(?:json)?\s*|\s*```$", RegexOptions.IgnoreCase | RegexOptions.Compiled)]
    private static partial Regex MarkdownFenceRegex();

    public async Task<LlmTranslationResult> TranslateBatchAsync(LlmTranslationRequest request, CancellationToken ct = default)
    {
        if (request.Blocks.Count == 0)
            return new LlmTranslationResult([], string.Empty, string.Empty, false, false, 0, 0, 0, "stop");

        var runtime = await settingsService.ResolveStageAsync(request.UserId, request.Stage, ct);
        var traceId = request.TraceId == Guid.Empty ? tracer.StartTrace($"Llm.{request.Stage}") : request.TraceId;
        var sw = Stopwatch.StartNew();

        try
        {
            var result = request.Blocks.Count > MaxBlocksPerChunk
                ? await ExecuteChunkedAsync(traceId, runtime, request, ct)
                : await ExecuteSingleWithFallbackAsync(traceId, runtime, request, ct);

            sw.Stop();
            RecordTranslationStep(traceId, request, result, (int)sw.ElapsedMilliseconds, result.FinishReason == "length" ? "Truncated" : "Success");
            return result;
        }
        finally
        {
            if (request.TraceId == Guid.Empty)
                tracer.CompleteTrace(traceId, "Completed", sw.ElapsedMilliseconds);
        }
    }

    private async Task<LlmTranslationResult> ExecuteChunkedAsync(
        Guid traceId, ResolvedStageRuntime runtime, LlmTranslationRequest request, CancellationToken ct)
    {
        var allBlocks = request.Blocks;
        var chunkRequests = new List<LlmTranslationRequest>();
        for (var offset = 0; offset < allBlocks.Count; offset += MaxBlocksPerChunk)
        {
            var slice = allBlocks.Skip(offset).Take(MaxBlocksPerChunk).ToList();
            var contextBuilder = new StringBuilder();
            if (!string.IsNullOrWhiteSpace(request.SeriesContext))
                contextBuilder.AppendLine(request.SeriesContext.Trim());

            // Rolling context carry: include previous 3 source dialogue lines (read-only)
            // so character names, tone, and speaker continuity stay consistent across chunks.
            if (offset > 0)
            {
                var prevTail = allBlocks.Skip(Math.Max(0, offset - 3)).Take(3).Select(b => b.SourceText);
                contextBuilder.AppendLine("Previous scene context (DO NOT translate, context only):");
                foreach (var line in prevTail)
                    contextBuilder.AppendLine($"  - {line}");
            }

            chunkRequests.Add(request with
            {
                TraceId = traceId,
                Blocks = slice,
                SeriesContext = contextBuilder.Length > 0 ? contextBuilder.ToString().Trim() : request.SeriesContext
            });
        }

        var chunkResults = new LlmTranslationResult[chunkRequests.Count];
        using (var gate = new SemaphoreSlim(MaxConcurrentChunks, MaxConcurrentChunks))
        {
            var tasks = chunkRequests.Select(async (chunkReq, idx) =>
            {
                await gate.WaitAsync(ct);
                try
                {
                    chunkResults[idx] = await ExecuteSingleWithFallbackAsync(traceId, runtime, chunkReq, ct);
                }
                finally
                {
                    gate.Release();
                }
            });
            await Task.WhenAll(tasks);
        }

        var mergedBlocks = new List<TranslatedDialogueBlock>(allBlocks.Count);
        var mergedCandidates = new Dictionary<string, GlossaryCandidateDto>(StringComparer.OrdinalIgnoreCase);
        var totalIn = 0;
        var totalOut = 0;
        var totalLatency = 0;
        var usedFallback = false;
        var retried = false;

        foreach (var cr in chunkResults)
        {
            mergedBlocks.AddRange(cr.Blocks);
            totalIn += cr.TokensIn;
            totalOut += cr.TokensOut;
            totalLatency = Math.Max(totalLatency, cr.LatencyMs);
            usedFallback |= cr.UsedFallbackProvider;
            retried |= cr.RetriedWithoutOptionalParams;
            if (cr.GlossaryCandidates is not null)
            {
                foreach (var c in cr.GlossaryCandidates)
                    mergedCandidates.TryAdd(c.SourceTerm, c);
            }
        }

        var first = chunkResults[0];
        return new LlmTranslationResult(
            mergedBlocks, first.ProviderUsed, first.ModelUsed, usedFallback, retried,
            totalIn, totalOut, totalLatency, "stop", mergedCandidates.Values.ToList());
    }

    private async Task<LlmTranslationResult> ExecuteSingleWithFallbackAsync(
        Guid traceId, ResolvedStageRuntime runtime, LlmTranslationRequest request, CancellationToken ct)
    {
        try
        {
            return await ExecuteWithProviderAsync(
                traceId, runtime.Provider, runtime.ModelId, runtime.BaseUrl, runtime.ApiKey,
                runtime.Temperature, runtime.MaxTokens, request, usedFallback: false, ct);
        }
        catch (Exception primaryEx) when (
            runtime.AllowFallbackToSecondaryProvider &&
            !string.IsNullOrWhiteSpace(runtime.SecondaryProvider) &&
            !string.IsNullOrWhiteSpace(runtime.SecondaryModelId) &&
            !string.IsNullOrWhiteSpace(runtime.SecondaryBaseUrl))
        {
            tracer.RecordException(new ExceptionRecord(
                traceId, "Wbtoon.Infrastructure", nameof(UnifiedLlmClient), nameof(TranslateBatchAsync), primaryEx,
                new { primaryProvider = runtime.Provider, secondaryProvider = runtime.SecondaryProvider }));

            return await ExecuteWithProviderAsync(
                traceId, runtime.SecondaryProvider!, runtime.SecondaryModelId!, runtime.SecondaryBaseUrl!, runtime.SecondaryApiKey,
                runtime.Temperature, runtime.MaxTokens, request, usedFallback: true, ct);
        }
    }

    public static string StripReasoningAndJsonFences(string rawContent)
    {
        if (string.IsNullOrWhiteSpace(rawContent))
            return string.Empty;

        var stripped = ReasoningBlockRegex().Replace(rawContent, string.Empty).Trim();
        var openThinkIdx = stripped.IndexOf("<think>", StringComparison.OrdinalIgnoreCase);
        if (openThinkIdx >= 0)
        {
            var jsonStart = stripped.IndexOf('{', openThinkIdx);
            stripped = jsonStart >= 0 ? stripped[jsonStart..] : stripped[..openThinkIdx];
        }

        return MarkdownFenceRegex().Replace(stripped.Trim(), string.Empty).Trim();
    }

    private async Task<LlmTranslationResult> ExecuteWithProviderAsync(
        Guid traceId, string provider, string modelId, string baseUrl, string? apiKey,
        double? temperature, int? maxTokens, LlmTranslationRequest request, bool usedFallback, CancellationToken ct)
    {
        var endpointUrl = $"{baseUrl.TrimEnd('/')}/chat/completions";
        var effectiveTemp = temperature ?? GetDefaultTemperature(request.Stage);
        var isLiveFast = request.Stage == PipelineStageType.LiveLlm;
        // Reasoning/thinking models (e.g. gemini-3.8-flash-tiered) count internal <think> tokens
        // against max_tokens; disable reasoning for LiveLlm fast mode and give 16384 for StudioLlm.
        var effectiveMaxTokens = maxTokens ?? (isLiveFast ? 4096 : 16384);
        var reasoningEffort = isLiveFast ? "none" : null;
        var (systemPrompt, userPrompt) = BuildPrompts(request);

        var attempt0 = await SendChatCompletionAsync(
            traceId, provider, endpointUrl, modelId, apiKey, systemPrompt, userPrompt,
            effectiveTemp, effectiveMaxTokens, reasoningEffort, retryAttempt: 0, ct);

        var retriedWithoutParams = false;
        var finalAttempt = attempt0;

        if (attempt0.StatusCode == HttpStatusCode.BadRequest && ShouldRetryWithoutOptionalParams(attempt0.RawBody))
        {
            retriedWithoutParams = true;
            finalAttempt = await SendChatCompletionAsync(
                traceId, provider, endpointUrl, modelId, apiKey, systemPrompt, userPrompt,
                temperature: null, maxTokens: null, reasoningEffort: null, retryAttempt: 1, ct);
        }

        if (!finalAttempt.IsSuccess)
        {
            throw new HttpRequestException(
                $"LLM request to '{provider}' ({modelId}) failed with HTTP {(int)finalAttempt.StatusCode}: {finalAttempt.RawBody}",
                null,
                finalAttempt.StatusCode);
        }

        try
        {
            return ParseCompletionPayload(
                traceId, finalAttempt.RawBody, provider, modelId, usedFallback, retriedWithoutParams, finalAttempt.LatencyMs, request);
        }
        catch (InvalidOperationException ex) when (!retriedWithoutParams && request.Blocks.Count >= 5 && ex.Message.Contains("finish_reason == 'length'", StringComparison.OrdinalIgnoreCase))
        {
            // Thinking model hit max_tokens cap before finishing JSON; retry once without max_tokens cap.
            var retryAttempt = await SendChatCompletionAsync(
                traceId, provider, endpointUrl, modelId, apiKey, systemPrompt, userPrompt,
                temperature: effectiveTemp, maxTokens: null, reasoningEffort: null, retryAttempt: 1, ct);
            if (!retryAttempt.IsSuccess)
                throw;

            return ParseCompletionPayload(
                traceId, retryAttempt.RawBody, provider, modelId, usedFallback, true, retryAttempt.LatencyMs, request);
        }
    }

    private async Task<HttpCallAttemptResult> SendChatCompletionAsync(
        Guid traceId, string provider, string endpointUrl, string modelId, string? apiKey,
        string systemPrompt, string userPrompt, double? temperature, int? maxTokens, string? reasoningEffort, int retryAttempt, CancellationToken ct)
    {
        var payload = new JsonObject
        {
            ["model"] = modelId,
            ["messages"] = new JsonArray
            {
                new JsonObject { ["role"] = "system", ["content"] = systemPrompt },
                new JsonObject { ["role"] = "user", ["content"] = userPrompt }
            }
        };

        if (temperature.HasValue)
            payload["temperature"] = temperature.Value;
        if (maxTokens.HasValue)
            payload["max_tokens"] = maxTokens.Value;
        if (!string.IsNullOrWhiteSpace(reasoningEffort))
            payload["reasoning_effort"] = reasoningEffort;

        var client = httpClientFactory.CreateClient("UnifiedLlm");
        using var httpReq = new HttpRequestMessage(HttpMethod.Post, endpointUrl)
        {
            Content = new StringContent(payload.ToJsonString(JsonOptions), Encoding.UTF8, "application/json")
        };

        if (!string.IsNullOrWhiteSpace(apiKey))
            httpReq.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);

        var sw = Stopwatch.StartNew();
        using var resp = await client.SendAsync(httpReq, ct);
        var rawBody = await resp.Content.ReadAsStringAsync(ct);
        sw.Stop();

        tracer.RecordExternalApiCall(new ExternalApiCallRecord(
            traceId, provider, endpointUrl, modelId, (int)resp.StatusCode, (int)sw.ElapsedMilliseconds, retryAttempt,
            resp.IsSuccessStatusCode ? null : rawBody[..Math.Min(rawBody.Length, 300)]));

        return new HttpCallAttemptResult(resp.StatusCode, resp.IsSuccessStatusCode, rawBody, (int)sw.ElapsedMilliseconds);
    }

    private LlmTranslationResult ParseCompletionPayload(
        Guid traceId, string responseJson, string provider, string modelId,
        bool usedFallback, bool retriedWithoutOptionalParams, int latencyMs, LlmTranslationRequest request)
    {
        using var doc = JsonDocument.Parse(responseJson);
        var root = doc.RootElement;

        var tokensIn = root.TryGetProperty("usage", out var usage) && usage.TryGetProperty("prompt_tokens", out var pt) ? pt.GetInt32() : 0;
        var tokensOut = root.TryGetProperty("usage", out usage) && usage.TryGetProperty("completion_tokens", out var ctEl) ? ctEl.GetInt32() : 0;

        if (!root.TryGetProperty("choices", out var choices) || choices.GetArrayLength() == 0)
            throw new InvalidOperationException("LLM response contained no choices.");

        var firstChoice = choices[0];
        var finishReason = firstChoice.TryGetProperty("finish_reason", out var fr) ? fr.GetString() : null;
        var content = firstChoice.GetProperty("message").GetProperty("content").GetString() ?? string.Empty;
        var cleaned = StripReasoningAndJsonFences(content);

        if (!TryParseTranslationsJson(cleaned, out var parsedBlocks, out var candidates) ||
            (finishReason == "length" && parsedBlocks.Count < request.Blocks.Count))
        {
            var msg = finishReason == "length"
                ? $"LLM output truncated (finish_reason == 'length'): received {parsedBlocks.Count}/{request.Blocks.Count} blocks."
                : "LLM output was not valid translation JSON.";

            tracer.RecordStep(new FunctionStepRecord(
                traceId, "Wbtoon.Infrastructure", nameof(UnifiedLlmClient), nameof(ParseCompletionPayload),
                new { request.Stage, provider, modelId }, new { finishReason }, new { error = msg }, latencyMs, Status: "Truncated"));
            throw new InvalidOperationException(msg);
        }

        if (request.Blocks.Count > 0)
        {
            var requestedIds = request.Blocks.Select(b => b.Id).ToHashSet(StringComparer.Ordinal);
            var matchedCount = parsedBlocks.Count(b =>
                requestedIds.Contains(b.Id) && !string.IsNullOrWhiteSpace(b.TranslatedText));
            var minRequired = request.Blocks.Count >= 3
                ? (int)Math.Ceiling(request.Blocks.Count * 0.5)
                : 1;

            if (matchedCount < minRequired)
            {
                var msg = $"LLM returned insufficient translations ({matchedCount}/{request.Blocks.Count} matched blocks).";
                tracer.RecordStep(new FunctionStepRecord(
                    traceId, "Wbtoon.Infrastructure", nameof(UnifiedLlmClient), nameof(ParseCompletionPayload),
                    new { request.Stage, provider, modelId }, new { finishReason }, new { error = msg }, latencyMs, Status: "Insufficient"));
                throw new InvalidOperationException(msg);
            }
        }

        return new LlmTranslationResult(
            parsedBlocks, provider, modelId, usedFallback, retriedWithoutOptionalParams, tokensIn, tokensOut, latencyMs, finishReason, candidates);
    }

    private static bool TryParseTranslationsJson(
        string cleanedJson,
        out List<TranslatedDialogueBlock> blocks,
        out List<GlossaryCandidateDto> candidates)
    {
        blocks = [];
        candidates = [];
        try
        {
            using var doc = JsonDocument.Parse(cleanedJson);
            JsonElement arrayEl;
            if (doc.RootElement.ValueKind == JsonValueKind.Object &&
                doc.RootElement.TryGetProperty("translations", out var trProp) &&
                trProp.ValueKind == JsonValueKind.Array)
            {
                arrayEl = trProp;
                if (doc.RootElement.TryGetProperty("glossaryCandidates", out var candProp) &&
                    candProp.ValueKind == JsonValueKind.Array)
                {
                    foreach (var cand in candProp.EnumerateArray())
                    {
                        var srcTerm = cand.TryGetProperty("sourceTerm", out var sEl) ? sEl.GetString() : null;
                        var dstTerm = cand.TryGetProperty("targetTerm", out var tEl) ? tEl.GetString() : null;
                        var cat = cand.TryGetProperty("category", out var cEl) ? cEl.GetString() : null;
                        if (!string.IsNullOrWhiteSpace(srcTerm) && !string.IsNullOrWhiteSpace(dstTerm))
                        {
                            candidates.Add(new GlossaryCandidateDto(
                                srcTerm.Trim(),
                                dstTerm.Trim(),
                                string.IsNullOrWhiteSpace(cat) ? "Character" : cat.Trim()));
                        }
                    }
                }
            }
            else if (doc.RootElement.ValueKind == JsonValueKind.Array)
            {
                arrayEl = doc.RootElement;
            }
            else
            {
                return false;
            }

            foreach (var item in arrayEl.EnumerateArray())
            {
                string? id = null;
                if (item.TryGetProperty("id", out var idEl))
                {
                    id = idEl.ValueKind == JsonValueKind.Number ? idEl.GetRawText() : idEl.GetString();
                }

                var text = GetFirstStringProperty(item, "translatedText", "tr", "text", "translation", "t");

                if (string.IsNullOrWhiteSpace(id) || text is null)
                    continue;

                double? confidence = item.TryGetProperty("confidence", out var cEl) && cEl.ValueKind == JsonValueKind.Number ? cEl.GetDouble() : null;
                var notes = item.TryGetProperty("notes", out var nEl) ? nEl.GetString() : null;
                var styleHint = item.TryGetProperty("styleHint", out var shEl) ? shEl.GetString() : null;
                blocks.Add(new TranslatedDialogueBlock(id, text, confidence, notes, styleHint));
            }

            return true;
        }
        catch (JsonException)
        {
            return false;
        }
    }

    private void RecordTranslationStep(Guid traceId, LlmTranslationRequest request, LlmTranslationResult result, int durationMs, string status) =>
        tracer.RecordStep(new FunctionStepRecord(
            traceId,
            "Wbtoon.Infrastructure",
            nameof(UnifiedLlmClient),
            nameof(TranslateBatchAsync),
            new { request.Stage, blockCount = request.Blocks.Count, request.TargetLang },
            new { result.ProviderUsed, result.ModelUsed, result.UsedFallbackProvider, result.RetriedWithoutOptionalParams, result.FinishReason },
            new { translatedCount = result.Blocks.Count, result.TokensIn, result.TokensOut },
            durationMs,
            Status: status));

    private static bool ShouldRetryWithoutOptionalParams(string errorBody) =>
        errorBody.Contains("temperature", StringComparison.OrdinalIgnoreCase) ||
        errorBody.Contains("max_tokens", StringComparison.OrdinalIgnoreCase) ||
        errorBody.Contains("max_completion_tokens", StringComparison.OrdinalIgnoreCase) ||
        errorBody.Contains("reasoning_effort", StringComparison.OrdinalIgnoreCase) ||
        errorBody.Contains("unsupported", StringComparison.OrdinalIgnoreCase);

    private static double GetDefaultTemperature(PipelineStageType stage) => stage switch
    {
        PipelineStageType.GlossaryQcLlm => 0.1,
        PipelineStageType.LiveLlm => 0.2,
        _ => 0.3
    };

    private static string? GetFirstStringProperty(JsonElement obj, params string[] names)
    {
        foreach (var name in names)
        {
            if (obj.TryGetProperty(name, out var prop) && prop.ValueKind == JsonValueKind.String)
            {
                var value = prop.GetString();
                if (value is not null)
                    return value;
            }
        }
        return null;
    }

    private static (string SystemPrompt, string UserPrompt) BuildPrompts(LlmTranslationRequest request)
    {
        if (request.Stage == PipelineStageType.LiveLlm)
        {
            var fastPrompt =
                $"Fast webtoon translator to '{request.TargetLang}'. Translate EVERY input item's 'src' text into '{request.TargetLang}' inside 'tr'. " +
                "Return ONLY valid compact JSON: {\"translations\":[{\"id\":\"...\",\"tr\":\"...\"}]}. " +
                "Keep exact ids. Never return an empty translations array and never leave text untranslated. No commentary, no markdown.";
            var compactBlocks = request.Blocks.Select(b => new { id = b.Id, src = b.SourceText });
            return (fastPrompt, JsonSerializer.Serialize(new { lang = request.TargetLang, b = compactBlocks }, JsonOptions));
        }

        var stageInstruction = request.Stage switch
        {
            PipelineStageType.LiveLlm => "Translate fast and naturally for live webtoon overlay reading.",
            PipelineStageType.GlossaryQcLlm => "Audit and refine translations strictly against the glossary and character tone.",
            _ => "Provide high-craft studio webtoon localization preserving emotion, SFX nuance, and conciseness."
        };

        var sb = new StringBuilder();
        sb.AppendLine($"You are a professional webtoon translator targeting '{request.TargetLang}'. {stageInstruction}");
        sb.AppendLine("Return ONLY valid JSON matching: {\"translations\":[{\"id\":\"...\",\"translatedText\":\"...\",\"styleHint\":\"normal|shout|whisper|system|narration|handwritten|demonic|sfx\"}],\"glossaryCandidates\":[{\"sourceTerm\":\"...\",\"targetTerm\":\"...\",\"category\":\"Character|Skill|Place|Sect\"}]}.");
        sb.AppendLine("Preserve block order and exact ids. Keep mandatory glossary translations exact. Do not include commentary or markdown fences.");

        if (request.GlossaryTerms is { Count: > 0 })
        {
            sb.AppendLine("Mandatory Glossary:");
            foreach (var (src, dst) in request.GlossaryTerms)
                sb.AppendLine($"- {src} => {dst}");
        }

        if (!string.IsNullOrWhiteSpace(request.SeriesContext))
            sb.AppendLine($"Series Context: {request.SeriesContext}");

        return (sb.ToString(), JsonSerializer.Serialize(new { targetLang = request.TargetLang, blocks = request.Blocks }, JsonOptions));
    }

    private sealed record HttpCallAttemptResult(HttpStatusCode StatusCode, bool IsSuccess, string RawBody, int LatencyMs);
}
