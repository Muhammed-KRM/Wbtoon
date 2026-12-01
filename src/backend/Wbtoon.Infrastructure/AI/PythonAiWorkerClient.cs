using System.Diagnostics;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Wbtoon.Application.Interfaces;

namespace Wbtoon.Infrastructure.AI;

public sealed class PythonAiWorkerClient : IAiWorkerClient
{
    public const string HttpClientName = "PythonAiWorker";
    private const string DefaultWorkerUrl = "http://127.0.0.1:5305";

    private static readonly JsonSerializerOptions SnakeCaseJsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };

    private readonly IHttpClientFactory _httpClientFactory;
    private readonly IDiagnosticTracer _tracer;
    private readonly string _baseUrl;

    [ActivatorUtilitiesConstructor]
    public PythonAiWorkerClient(
        IHttpClientFactory httpClientFactory,
        IConfiguration configuration,
        IDiagnosticTracer tracer)
        : this(httpClientFactory, tracer, ResolveBaseUrl(configuration))
    {
    }

    public PythonAiWorkerClient(
        IHttpClientFactory httpClientFactory,
        IDiagnosticTracer tracer,
        string? baseUrl = null)
    {
        _httpClientFactory = httpClientFactory;
        _tracer = tracer;
        _baseUrl = (string.IsNullOrWhiteSpace(baseUrl) ? DefaultWorkerUrl : baseUrl).Trim().TrimEnd('/');
    }

    public async Task<AiWorkerAnalyzeResponse> AnalyzeAsync(
        Guid traceId,
        IReadOnlyList<string> pagesBase64,
        string sourceLang,
        string detectModel,
        string ocrModel,
        CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(pagesBase64);

        var payload = new AnalyzeWorkerRequest(
            TraceId: traceId.ToString("D"),
            PagesBase64: pagesBase64,
            SourceLang: sourceLang,
            DetectModel: detectModel,
            OcrModel: ocrModel);

        var response = await PostWorkerAsync<AnalyzeWorkerRequest, AiWorkerAnalyzeResponse>(
            traceId,
            "/v1/analyze",
            $"{detectModel}+{ocrModel}",
            payload,
            ct);

        ForwardPythonTelemetry(traceId, response.GetTelemetrySteps());
        return response;
    }

    public async Task<AiWorkerRenderResponse> RenderAsync(
        Guid traceId,
        IReadOnlyList<string> pagesBase64,
        IReadOnlyList<WorkerSliceMapEntry> sliceMap,
        IReadOnlyList<WorkerTranslatedBlockInput> translatedBlocks,
        string inpaintModel,
        CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(pagesBase64);
        ArgumentNullException.ThrowIfNull(sliceMap);
        ArgumentNullException.ThrowIfNull(translatedBlocks);

        var blocks = translatedBlocks.Select(b => new RenderBlockPayload(
            BlockId: b.Id,
            SegmentIndex: b.SegmentIndex,
            Bbox: b.Bbox,
            Polygon: b.Polygon,
            BgRgb: b.BgRgb,
            IsSolidBubble: b.IsSolidBubble,
            SourceText: b.SourceText,
            TranslatedText: b.TranslatedText,
            BubbleMaskBbox: b.BubbleMaskBbox,
            FontSizeHint: b.FontSizeHint,
            Style: b.Style,
            StyleHint: b.StyleHint)).ToList();

        var payload = new RenderWorkerRequest(
            TraceId: traceId.ToString("D"),
            PagesBase64: pagesBase64,
            SliceMap: sliceMap,
            TranslatedBlocks: blocks,
            InpaintModel: inpaintModel);

        var response = await PostWorkerAsync<RenderWorkerRequest, AiWorkerRenderResponse>(
            traceId,
            "/v1/render",
            inpaintModel,
            payload,
            ct);

        ForwardPythonTelemetry(traceId, response.GetTelemetrySteps());
        return response;
    }

    private async Task<TResponse> PostWorkerAsync<TRequest, TResponse>(
        Guid traceId,
        string path,
        string modelId,
        TRequest payload,
        CancellationToken ct)
    {
        var endpointUrl = $"{_baseUrl}{path}";
        var client = _httpClientFactory.CreateClient(HttpClientName);
        var json = JsonSerializer.Serialize(payload, SnakeCaseJsonOptions);

        using var httpRequest = new HttpRequestMessage(HttpMethod.Post, endpointUrl)
        {
            Content = new StringContent(json, Encoding.UTF8, "application/json")
        };
        httpRequest.Headers.TryAddWithoutValidation("X-Trace-Id", traceId.ToString("D"));

        var sw = Stopwatch.StartNew();
        using var httpResponse = await client.SendAsync(httpRequest, HttpCompletionOption.ResponseHeadersRead, ct);
        var rawBody = await httpResponse.Content.ReadAsStringAsync(ct);
        sw.Stop();

        _tracer.RecordExternalApiCall(new ExternalApiCallRecord(
            traceId,
            "wbtoon-ai-worker",
            endpointUrl,
            modelId,
            (int)httpResponse.StatusCode,
            (int)sw.ElapsedMilliseconds,
            RetryAttempt: 0,
            httpResponse.IsSuccessStatusCode ? null : rawBody[..Math.Min(rawBody.Length, 300)]));

        if (!httpResponse.IsSuccessStatusCode)
        {
            throw new HttpRequestException(
                $"Python AI Worker call to '{path}' failed with HTTP {(int)httpResponse.StatusCode}: {rawBody}",
                null,
                httpResponse.StatusCode);
        }

        var parsed = JsonSerializer.Deserialize<TResponse>(rawBody, SnakeCaseJsonOptions)
            ?? throw new InvalidOperationException($"Python AI Worker '{path}' returned an empty JSON body.");

        return parsed;
    }

    private void ForwardPythonTelemetry(Guid traceId, IReadOnlyList<WorkerFunctionStepTelemetry>? steps)
    {
        if (steps is null || steps.Count == 0)
            return;

        foreach (var step in steps)
        {
            _tracer.RecordStep(new FunctionStepRecord(
                traceId,
                string.IsNullOrWhiteSpace(step.ServiceName) ? "Wbtoon.AiWorker" : step.ServiceName,
                step.ClassName,
                step.MethodName,
                step.InputSummary,
                step.LocalVars,
                new { step.StepId, step.ErrorMessage, step.StartedAtUtc },
                (int)Math.Round(step.DurationMs),
                (int)Math.Round(step.VramUsedMb),
                string.IsNullOrWhiteSpace(step.Status) ? "Success" : step.Status));
        }
    }

    private static string ResolveBaseUrl(IConfiguration configuration) =>
        configuration["AI_WORKER_URL"]
        ?? Environment.GetEnvironmentVariable("AI_WORKER_URL")
        ?? DefaultWorkerUrl;

    private sealed record AnalyzeWorkerRequest(
        string TraceId,
        IReadOnlyList<string> PagesBase64,
        string SourceLang,
        string DetectModel,
        string OcrModel);

    private sealed record RenderBlockPayload(
        string BlockId,
        int SegmentIndex,
        int[] Bbox,
        IReadOnlyList<WorkerPoint2D> Polygon,
        int[] BgRgb,
        bool IsSolidBubble,
        string SourceText,
        string TranslatedText,
        int[]? BubbleMaskBbox,
        double? FontSizeHint,
        WorkerTextStyleDto? Style,
        string? StyleHint);

    private sealed record RenderWorkerRequest(
        string TraceId,
        IReadOnlyList<string> PagesBase64,
        IReadOnlyList<WorkerSliceMapEntry> SliceMap,
        IReadOnlyList<RenderBlockPayload> TranslatedBlocks,
        string InpaintModel);
}
