using Wbtoon.Domain.Entities;

namespace Wbtoon.Application.Interfaces;

public sealed record FunctionStepRecord(
    Guid TraceId,
    string ServiceName,
    string ClassName,
    string MethodName,
    object? InputArgs,
    object? LocalVars,
    object? ReturnSummary,
    int DurationMs,
    int VramUsedMb = 0,
    string Status = "Success");

public sealed record StageTelemetryRecord(
    Guid TraceId,
    Guid? JobId,
    int PageIndex,
    string StageName,
    string ModelUsed,
    int BubbleCount,
    bool CacheHit,
    int TokensIn,
    int TokensOut,
    int LatencyMs);

public sealed record ExternalApiCallRecord(
    Guid TraceId,
    string ProviderName,
    string EndpointUrl,
    string ModelId,
    int HttpStatusCode,
    int LatencyMs,
    int RetryAttempt,
    string? ErrorSnippet);

public sealed record ExceptionRecord(
    Guid TraceId,
    string ServiceName,
    string ClassName,
    string MethodName,
    Exception Exception,
    object? VariablesAtCrash = null);

public interface IDiagnosticTracer
{
    Guid StartTrace(string operationName, string clientPlatform = "api", Guid? userId = null, string? correlationId = null);
    void CompleteTrace(Guid traceId, string finalStatus, long totalDurationMs);
    void RecordStep(FunctionStepRecord step);
    void RecordStageTelemetry(StageTelemetryRecord telemetry);
    void RecordExternalApiCall(ExternalApiCallRecord apiCall);
    void RecordException(ExceptionRecord exception);
}

public interface IDiagnosticQueryService
{
    Task<IReadOnlyList<ExecutionTrace>> GetRecentTracesAsync(int limit, CancellationToken ct);
    Task<IReadOnlyList<FunctionStepLog>> GetStepsByTraceAsync(Guid traceId, CancellationToken ct);
    Task<IReadOnlyList<PipelineStageTelemetry>> GetTelemetryByTraceAsync(Guid traceId, CancellationToken ct);
    Task<IReadOnlyList<ExternalApiCallLog>> GetExternalCallsByTraceAsync(Guid traceId, CancellationToken ct);
    Task<IReadOnlyList<SystemExceptionLog>> GetRecentExceptionsAsync(int limit, bool unresolvedOnly, CancellationToken ct);
}
