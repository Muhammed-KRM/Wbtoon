using Microsoft.AspNetCore.Mvc;
using Wbtoon.Application.Interfaces;

namespace Wbtoon.Api.Controllers;

[ApiController]
[Route("api/v1/diagnostics")]
public sealed class DiagnosticsController(
    IDiagnosticQueryService queryService,
    IDiagnosticTracer tracer) : ControllerBase
{
    public sealed record WorkerStepEventDto(
        Guid TraceId,
        string ServiceName,
        string ClassName,
        string MethodName,
        object? InputArgs,
        object? LocalVars,
        object? ReturnSummary,
        int DurationMs,
        int VramUsedMb,
        string Status);

    [HttpGet("traces")]
    public async Task<IActionResult> GetTraces([FromQuery] int limit = 50, CancellationToken ct = default) =>
        Ok(await queryService.GetRecentTracesAsync(limit, ct));

    [HttpGet("traces/{traceId:guid}/steps")]
    public async Task<IActionResult> GetTraceSteps(Guid traceId, CancellationToken ct = default) =>
        Ok(await queryService.GetStepsByTraceAsync(traceId, ct));

    [HttpGet("traces/{traceId:guid}/telemetry")]
    public async Task<IActionResult> GetTraceTelemetry(Guid traceId, CancellationToken ct = default) =>
        Ok(await queryService.GetTelemetryByTraceAsync(traceId, ct));

    [HttpGet("traces/{traceId:guid}/api-calls")]
    public async Task<IActionResult> GetTraceExternalCalls(Guid traceId, CancellationToken ct = default) =>
        Ok(await queryService.GetExternalCallsByTraceAsync(traceId, ct));

    [HttpGet("exceptions")]
    public async Task<IActionResult> GetExceptions([FromQuery] int limit = 50, [FromQuery] bool unresolvedOnly = false, CancellationToken ct = default) =>
        Ok(await queryService.GetRecentExceptionsAsync(limit, unresolvedOnly, ct));

    [HttpPost("worker-events")]
    public IActionResult IngestWorkerEvent([FromBody] WorkerStepEventDto dto)
    {
        tracer.RecordStep(new FunctionStepRecord(
            dto.TraceId,
            dto.ServiceName,
            dto.ClassName,
            dto.MethodName,
            dto.InputArgs,
            dto.LocalVars,
            dto.ReturnSummary,
            dto.DurationMs,
            dto.VramUsedMb,
            dto.Status));
        return Accepted();
    }
}
