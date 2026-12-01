using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Wbtoon.Application.Interfaces;
using Wbtoon.Infrastructure.Diagnostics;
using Wbtoon.Infrastructure.Persistence;

namespace Wbtoon.IntegrationTests;

public sealed class DiagnosticLoggingIntegrationTests
{
    private const string ConnStr =
        "Host=127.0.0.1;Port=5435;Database=wbtoon;Username=wbtoon_dev;Password=wbtoon_local_pg_2026;Include Error Detail=true";

    [Fact]
    public async Task BoundedDiagnosticTracer_PersistsTraceStepsAndExceptionToPostgres()
    {
        var services = new ServiceCollection();
        services.AddDbContext<LogDbContext>(opt => opt.UseNpgsql(ConnStr));
        await using var sp = services.BuildServiceProvider();

        var tracer = new BoundedDiagnosticTracer();
        var flusher = new BackgroundLogFlushService(
            tracer,
            sp.GetRequiredService<IServiceScopeFactory>(),
            NullLogger<BackgroundLogFlushService>.Instance);

        var traceId = tracer.StartTrace("IntegrationTest.DiagnosticPipeline", "xunit");
        tracer.RecordStep(new FunctionStepRecord(
            traceId,
            "Wbtoon.Tests",
            nameof(DiagnosticLoggingIntegrationTests),
            "StepOne",
            new { apiKey = "sk-should-be-masked-123456789", page = 1 },
            new { bubbleCount = 7, vramMb = 1420 },
            new { ok = true },
            15,
            1420,
            "Success"));
        tracer.RecordStageTelemetry(new StageTelemetryRecord(
            traceId, null, 1, "OCR", "PaddleOCR-VL", 7, false, 120, 45, 22));
        tracer.RecordExternalApiCall(new ExternalApiCallRecord(
            traceId, "antigravity", "http://127.0.0.1:8045/v1/chat/completions", "gemini-3.8-flash-tiered", 200, 850, 0, null));
        tracer.RecordException(new ExceptionRecord(
            traceId, "Wbtoon.Tests", nameof(DiagnosticLoggingIntegrationTests), "SimulatedCatch",
            new InvalidOperationException("Test exception with sk-hidden123456789012"),
            new { currentBubble = 3 }));
        tracer.CompleteTrace(traceId, "Success", 887);

        var batch = tracer.DrainQueued();

        await flusher.FlushBatchAsync(batch, CancellationToken.None);

        using var verifyScope = sp.CreateScope();
        var query = new DiagnosticQueryService(verifyScope.ServiceProvider.GetRequiredService<LogDbContext>());

        var steps = await query.GetStepsByTraceAsync(traceId, CancellationToken.None);
        var telemetry = await query.GetTelemetryByTraceAsync(traceId, CancellationToken.None);
        var calls = await query.GetExternalCallsByTraceAsync(traceId, CancellationToken.None);
        var exceptions = await query.GetRecentExceptionsAsync(10, false, CancellationToken.None);

        Assert.Single(steps);
        Assert.DoesNotContain("sk-should-be-masked", steps[0].InputArgsMaskedJson);
        Assert.Contains("1420", steps[0].LocalVarsSnapshotJson);
        Assert.Single(telemetry);
        Assert.Single(calls);
        Assert.Contains(exceptions, e => e.TraceId == traceId && !e.Message.Contains("sk-hidden"));
    }
}
