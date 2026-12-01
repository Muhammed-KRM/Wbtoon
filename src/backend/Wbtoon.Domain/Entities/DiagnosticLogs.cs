namespace Wbtoon.Domain.Entities;

public sealed class ExecutionTrace
{
    public Guid TraceId { get; set; }
    public string CorrelationId { get; set; } = string.Empty;
    public Guid? UserId { get; set; }
    public string ClientPlatform { get; set; } = "api";
    public string OperationName { get; set; } = string.Empty;
    public string FinalStatus { get; set; } = "Running";
    public long TotalDurationMs { get; set; }
    public DateTimeOffset StartedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? EndedAt { get; set; }
}

public sealed class FunctionStepLog
{
    public long Id { get; set; }
    public Guid TraceId { get; set; }
    public int SequenceNo { get; set; }
    public string ServiceName { get; set; } = string.Empty;
    public string ClassName { get; set; } = string.Empty;
    public string MethodName { get; set; } = string.Empty;
    public string InputArgsMaskedJson { get; set; } = "{}";
    public string LocalVarsSnapshotJson { get; set; } = "{}";
    public string ReturnSummaryJson { get; set; } = "{}";
    public int DurationMs { get; set; }
    public int VramUsedMb { get; set; }
    public string Status { get; set; } = "Success";
    public DateTimeOffset LoggedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class PipelineStageTelemetry
{
    public long Id { get; set; }
    public Guid TraceId { get; set; }
    public Guid? JobId { get; set; }
    public int PageIndex { get; set; }
    public string StageName { get; set; } = string.Empty;
    public string ModelUsed { get; set; } = string.Empty;
    public int BubbleCount { get; set; }
    public bool CacheHit { get; set; }
    public int TokensIn { get; set; }
    public int TokensOut { get; set; }
    public int LatencyMs { get; set; }
    public DateTimeOffset LoggedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class ExternalApiCallLog
{
    public long Id { get; set; }
    public Guid TraceId { get; set; }
    public string ProviderName { get; set; } = string.Empty;
    public string EndpointUrl { get; set; } = string.Empty;
    public string ModelId { get; set; } = string.Empty;
    public int HttpStatusCode { get; set; }
    public int LatencyMs { get; set; }
    public int RetryAttempt { get; set; }
    public string? ErrorSnippet { get; set; }
    public DateTimeOffset LoggedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class SystemExceptionLog
{
    public Guid Id { get; set; }
    public Guid TraceId { get; set; }
    public string ServiceName { get; set; } = string.Empty;
    public string ClassName { get; set; } = string.Empty;
    public string MethodName { get; set; } = string.Empty;
    public string ExceptionType { get; set; } = string.Empty;
    public string Message { get; set; } = string.Empty;
    public string StackTrace { get; set; } = string.Empty;
    public string? InnerExceptionJson { get; set; }
    public string VariablesAtCrashJson { get; set; } = "{}";
    public string EnvironmentInfoJson { get; set; } = "{}";
    public bool IsResolved { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}
