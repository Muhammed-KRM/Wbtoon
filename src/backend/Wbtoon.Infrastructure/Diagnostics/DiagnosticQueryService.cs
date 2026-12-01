using Microsoft.EntityFrameworkCore;
using Wbtoon.Application.Interfaces;
using Wbtoon.Domain.Entities;
using Wbtoon.Infrastructure.Persistence;

namespace Wbtoon.Infrastructure.Diagnostics;

public sealed class DiagnosticQueryService(LogDbContext db) : IDiagnosticQueryService
{
    public async Task<IReadOnlyList<ExecutionTrace>> GetRecentTracesAsync(int limit, CancellationToken ct) =>
        await db.ExecutionTraces.AsNoTracking()
            .OrderByDescending(x => x.StartedAt)
            .Take(Math.Clamp(limit, 1, 200))
            .ToListAsync(ct);

    public async Task<IReadOnlyList<FunctionStepLog>> GetStepsByTraceAsync(Guid traceId, CancellationToken ct) =>
        await db.FunctionStepLogs.AsNoTracking()
            .Where(x => x.TraceId == traceId)
            .OrderBy(x => x.SequenceNo)
            .ToListAsync(ct);

    public async Task<IReadOnlyList<PipelineStageTelemetry>> GetTelemetryByTraceAsync(Guid traceId, CancellationToken ct) =>
        await db.PipelineStageTelemetries.AsNoTracking()
            .Where(x => x.TraceId == traceId)
            .OrderBy(x => x.PageIndex)
            .ThenBy(x => x.LoggedAt)
            .ToListAsync(ct);

    public async Task<IReadOnlyList<ExternalApiCallLog>> GetExternalCallsByTraceAsync(Guid traceId, CancellationToken ct) =>
        await db.ExternalApiCallLogs.AsNoTracking()
            .Where(x => x.TraceId == traceId)
            .OrderBy(x => x.LoggedAt)
            .ToListAsync(ct);

    public async Task<IReadOnlyList<SystemExceptionLog>> GetRecentExceptionsAsync(int limit, bool unresolvedOnly, CancellationToken ct)
    {
        var query = db.SystemExceptionLogs.AsNoTracking();
        if (unresolvedOnly)
            query = query.Where(x => !x.IsResolved);

        return await query
            .OrderByDescending(x => x.CreatedAt)
            .Take(Math.Clamp(limit, 1, 200))
            .ToListAsync(ct);
    }
}
