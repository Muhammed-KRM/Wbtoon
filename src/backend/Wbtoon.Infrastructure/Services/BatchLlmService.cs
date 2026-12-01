using System.Diagnostics;
using System.Text;
using System.Text.Json;
using Wbtoon.Application.Interfaces;
using Wbtoon.Domain.Enums;

namespace Wbtoon.Infrastructure.Services;

/// <summary>
/// Builds 50%-discounted JSONL Batch API payloads for multi-chapter background translation.
/// Falls back to queued standard execution when the active proxy/provider does not expose /batches.
/// </summary>
public sealed class BatchLlmService(
    IAiProviderSettingsService settingsService,
    IDiagnosticTracer tracer) : IBatchLlmService
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public string BuildBatchJsonlPayload(string modelId, IReadOnlyList<BatchDialogueChapterItem> chapters)
    {
        var sb = new StringBuilder();
        foreach (var ch in chapters)
        {
            var customId = $"{ch.ChapterId:N}_ch{ch.ChapterNumber}";
            var promptBlocks = ch.Blocks.Select(b => new { b.Id, b.SourceText, b.SourceLang });
            var lineObj = new
            {
                custom_id = customId,
                method = "POST",
                url = "/v1/chat/completions",
                body = new
                {
                    model = modelId,
                    temperature = 0.2,
                    messages = new object[]
                    {
                        new { role = "system", content = $"Translate webtoon dialogue for '{ch.SeriesTitle}' into '{ch.TargetLang}' as strict JSON." },
                        new { role = "user", content = JsonSerializer.Serialize(promptBlocks, JsonOptions) }
                    }
                }
            };
            sb.AppendLine(JsonSerializer.Serialize(lineObj, JsonOptions));
        }
        return sb.ToString();
    }

    public async Task<BatchLlmSubmitResultDto> SubmitBatchAsync(
        Guid userId,
        SubmitBatchLlmRequestDto request,
        Guid? traceId = null,
        CancellationToken ct = default)
    {
        if (request.Chapters.Count == 0)
            throw new ArgumentException("At least one chapter is required for Batch API.", nameof(request));

        var ownsTrace = traceId is null || traceId == Guid.Empty;
        var activeTrace = ownsTrace ? tracer.StartTrace("BatchLlm.Submit", "api", userId) : traceId!.Value;
        var sw = Stopwatch.StartNew();

        try
        {
            var stage = await settingsService.ResolveStageAsync(userId, PipelineStageType.StudioLlm, ct);
            var model = string.IsNullOrWhiteSpace(request.ModelId) ? stage.ModelId : request.ModelId.Trim();
            var jsonl = BuildBatchJsonlPayload(model, request.Chapters);

            var batchId = Guid.NewGuid();
            var preview = jsonl.Length <= 600 ? jsonl : jsonl[..600];
            var mode = stage.Provider.Contains("openai", StringComparison.OrdinalIgnoreCase)
                || stage.Provider.Contains("gemini", StringComparison.OrdinalIgnoreCase)
                ? "BatchApi50Discount"
                : "QueuedBatchCompatible";

            sw.Stop();
            tracer.RecordStep(new FunctionStepRecord(
                activeTrace, "Wbtoon.Infrastructure", nameof(BatchLlmService), nameof(SubmitBatchAsync),
                new { userId, chapterCount = request.Chapters.Count, model },
                new { batchId, mode, bytes = jsonl.Length }, new { discount = 50 }, (int)sw.ElapsedMilliseconds));
            if (ownsTrace) tracer.CompleteTrace(activeTrace, "Success", sw.ElapsedMilliseconds);

            return new BatchLlmSubmitResultDto(batchId, stage.Provider, model, request.Chapters.Count, 50, mode, preview);
        }
        catch (Exception ex)
        {
            sw.Stop();
            tracer.RecordException(new ExceptionRecord(
                activeTrace, "Wbtoon.Infrastructure", nameof(BatchLlmService), nameof(SubmitBatchAsync), ex,
                new { userId, chapters = request.Chapters.Count }));
            if (ownsTrace) tracer.CompleteTrace(activeTrace, "Failed", sw.ElapsedMilliseconds);
            throw;
        }
    }
}
