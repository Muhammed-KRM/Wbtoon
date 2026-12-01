using System.Collections.Concurrent;
using System.Text.Json;
using System.Threading.Channels;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Wbtoon.Application.Interfaces;
using Wbtoon.Domain.Entities;
using Wbtoon.Infrastructure.Persistence;

namespace Wbtoon.Infrastructure.Diagnostics;

public abstract record DiagnosticEnvelope;
public sealed record TraceStartEnvelope(ExecutionTrace Trace) : DiagnosticEnvelope;
public sealed record TraceCompleteEnvelope(Guid TraceId, string FinalStatus, long TotalDurationMs, DateTimeOffset EndedAt) : DiagnosticEnvelope;
public sealed record StepEnvelope(FunctionStepLog Step) : DiagnosticEnvelope;
public sealed record TelemetryEnvelope(PipelineStageTelemetry Telemetry) : DiagnosticEnvelope;
public sealed record ExternalCallEnvelope(ExternalApiCallLog Call) : DiagnosticEnvelope;
public sealed record ExceptionEnvelope(SystemExceptionLog Exception) : DiagnosticEnvelope;

public sealed class BoundedDiagnosticTracer : IDiagnosticTracer
{
    private readonly Channel<DiagnosticEnvelope> _channel = Channel.CreateBounded<DiagnosticEnvelope>(
        new BoundedChannelOptions(5000)
        {
            FullMode = BoundedChannelFullMode.DropOldest,
            SingleReader = true,
            SingleWriter = false
        });

    private readonly ConcurrentDictionary<Guid, int> _sequenceCounters = new();

    internal ChannelReader<DiagnosticEnvelope> Reader => _channel.Reader;

    public IReadOnlyList<DiagnosticEnvelope> DrainQueued()
    {
        var items = new List<DiagnosticEnvelope>();
        while (_channel.Reader.TryRead(out var item))
            items.Add(item);
        return items;
    }

    public Guid StartTrace(string operationName, string clientPlatform = "api", Guid? userId = null, string? correlationId = null)
    {
        var traceId = Guid.NewGuid();
        var trace = new ExecutionTrace
        {
            TraceId = traceId,
            CorrelationId = string.IsNullOrWhiteSpace(correlationId) ? traceId.ToString("N") : correlationId,
            UserId = userId,
            ClientPlatform = clientPlatform,
            OperationName = operationName,
            FinalStatus = "Running",
            StartedAt = DateTimeOffset.UtcNow
        };
        _channel.Writer.TryWrite(new TraceStartEnvelope(trace));
        return traceId;
    }

    public void CompleteTrace(Guid traceId, string finalStatus, long totalDurationMs)
    {
        _sequenceCounters.TryRemove(traceId, out _);
        _channel.Writer.TryWrite(new TraceCompleteEnvelope(traceId, finalStatus, totalDurationMs, DateTimeOffset.UtcNow));
    }

    public void RecordStep(FunctionStepRecord step)
    {
        var seq = _sequenceCounters.AddOrUpdate(step.TraceId, 1, (_, prev) => prev + 1);
        var entity = new FunctionStepLog
        {
            TraceId = step.TraceId,
            SequenceNo = seq,
            ServiceName = step.ServiceName,
            ClassName = step.ClassName,
            MethodName = step.MethodName,
            InputArgsMaskedJson = SecretMasker.SerializeMasked(step.InputArgs),
            LocalVarsSnapshotJson = SecretMasker.SerializeMasked(step.LocalVars),
            ReturnSummaryJson = SecretMasker.SerializeMasked(step.ReturnSummary),
            DurationMs = step.DurationMs,
            VramUsedMb = step.VramUsedMb,
            Status = step.Status,
            LoggedAt = DateTimeOffset.UtcNow
        };
        _channel.Writer.TryWrite(new StepEnvelope(entity));
    }

    public void RecordStageTelemetry(StageTelemetryRecord telemetry)
    {
        var entity = new PipelineStageTelemetry
        {
            TraceId = telemetry.TraceId,
            JobId = telemetry.JobId,
            PageIndex = telemetry.PageIndex,
            StageName = telemetry.StageName,
            ModelUsed = telemetry.ModelUsed,
            BubbleCount = telemetry.BubbleCount,
            CacheHit = telemetry.CacheHit,
            TokensIn = telemetry.TokensIn,
            TokensOut = telemetry.TokensOut,
            LatencyMs = telemetry.LatencyMs,
            LoggedAt = DateTimeOffset.UtcNow
        };
        _channel.Writer.TryWrite(new TelemetryEnvelope(entity));
    }

    public void RecordExternalApiCall(ExternalApiCallRecord apiCall)
    {
        var entity = new ExternalApiCallLog
        {
            TraceId = apiCall.TraceId,
            ProviderName = apiCall.ProviderName,
            EndpointUrl = SecretMasker.MaskString(apiCall.EndpointUrl),
            ModelId = apiCall.ModelId,
            HttpStatusCode = apiCall.HttpStatusCode,
            LatencyMs = apiCall.LatencyMs,
            RetryAttempt = apiCall.RetryAttempt,
            ErrorSnippet = SecretMasker.MaskString(apiCall.ErrorSnippet),
            LoggedAt = DateTimeOffset.UtcNow
        };
        _channel.Writer.TryWrite(new ExternalCallEnvelope(entity));
    }

    public void RecordException(ExceptionRecord ex)
    {
        var entity = new SystemExceptionLog
        {
            Id = Guid.NewGuid(),
            TraceId = ex.TraceId,
            ServiceName = ex.ServiceName,
            ClassName = ex.ClassName,
            MethodName = ex.MethodName,
            ExceptionType = ex.Exception.GetType().FullName ?? ex.Exception.GetType().Name,
            Message = SecretMasker.MaskString(ex.Exception.Message),
            StackTrace = SecretMasker.MaskString(ex.Exception.StackTrace ?? string.Empty),
            InnerExceptionJson = ex.Exception.InnerException is null
                ? null
                : SecretMasker.SerializeMasked(new
                {
                    type = ex.Exception.InnerException.GetType().Name,
                    message = ex.Exception.InnerException.Message
                }),
            VariablesAtCrashJson = SecretMasker.SerializeMasked(ex.VariablesAtCrash),
            EnvironmentInfoJson = JsonSerializer.Serialize(new
            {
                machine = Environment.MachineName,
                os = Environment.OSVersion.ToString(),
                dotnet = Environment.Version.ToString()
            }),
            CreatedAt = DateTimeOffset.UtcNow
        };
        _channel.Writer.TryWrite(new ExceptionEnvelope(entity));
    }
}

public sealed class BackgroundLogFlushService(
    BoundedDiagnosticTracer tracer,
    IServiceScopeFactory scopeFactory,
    ILogger<BackgroundLogFlushService> logger) : BackgroundService
{
    private readonly string _deadletterDir = Path.Combine(AppContext.BaseDirectory, "logs");

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        var batch = new List<DiagnosticEnvelope>(64);
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                using var delayCts = CancellationTokenSource.CreateLinkedTokenSource(stoppingToken);
                delayCts.CancelAfter(TimeSpan.FromMilliseconds(500));

                while (batch.Count < 50 && await tracer.Reader.WaitToReadAsync(delayCts.Token))
                {
                    while (batch.Count < 50 && tracer.Reader.TryRead(out var item))
                    {
                        batch.Add(item);
                    }
                }
            }
            catch (OperationCanceledException) when (!stoppingToken.IsCancellationRequested)
            {
                // 500ms flush penceresi doldu
            }

            if (batch.Count > 0)
            {
                await FlushBatchAsync(batch, stoppingToken);
                batch.Clear();
            }
        }
    }

    public async Task FlushBatchAsync(IReadOnlyList<DiagnosticEnvelope> batch, CancellationToken ct)
    {
        try
        {
            using var scope = scopeFactory.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<LogDbContext>();
            var completions = new List<TraceCompleteEnvelope>();

            foreach (var env in batch)
            {
                switch (env)
                {
                    case TraceStartEnvelope t:
                        db.ExecutionTraces.Add(t.Trace);
                        break;
                    case TraceCompleteEnvelope c:
                        completions.Add(c);
                        break;
                    case StepEnvelope s:
                        db.FunctionStepLogs.Add(s.Step);
                        break;
                    case TelemetryEnvelope tel:
                        db.PipelineStageTelemetries.Add(tel.Telemetry);
                        break;
                    case ExternalCallEnvelope ext:
                        db.ExternalApiCallLogs.Add(ext.Call);
                        break;
                    case ExceptionEnvelope ex:
                        db.SystemExceptionLogs.Add(ex.Exception);
                        break;
                }
            }

            await db.SaveChangesAsync(ct);

            foreach (var c in completions)
            {
                await db.ExecutionTraces
                    .Where(x => x.TraceId == c.TraceId)
                    .ExecuteUpdateAsync(s => s
                        .SetProperty(p => p.FinalStatus, c.FinalStatus)
                        .SetProperty(p => p.TotalDurationMs, c.TotalDurationMs)
                        .SetProperty(p => p.EndedAt, c.EndedAt), ct);
            }
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "LogDbContext flush basarisiz oldu; deadletter JSONL dosyasina yaziliyor.");
            await WriteDeadletterAsync(batch);
        }
    }

    private async Task WriteDeadletterAsync(IReadOnlyList<DiagnosticEnvelope> batch)
    {
        try
        {
            Directory.CreateDirectory(_deadletterDir);
            var filePath = Path.Combine(_deadletterDir, $"fallback_deadletter_{DateTime.UtcNow:yyyyMMdd}.jsonl");
            var lines = batch.Select(e => JsonSerializer.Serialize<object>(e));
            await File.AppendAllLinesAsync(filePath, lines);
        }
        catch (Exception ioEx)
        {
            logger.LogError(ioEx, "Deadletter JSONL yazimi da basarisiz oldu.");
        }
    }
}
