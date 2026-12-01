using Wbtoon.Application.Interfaces;
using Wbtoon.Infrastructure.Persistence;

namespace Wbtoon.Infrastructure.Messaging;

public sealed class ConsumerFailureGuard(AppDbContext db, IDiagnosticTracer tracer)
{
    public async Task ExecuteSafelyAsync(
        Guid traceId,
        string consumerName,
        Func<Task> action,
        CancellationToken ct = default)
    {
        try
        {
            await action();
        }
        catch (Exception ex)
        {
            db.ChangeTracker.Clear();
            tracer.RecordException(new ExceptionRecord(
                traceId == Guid.Empty ? Guid.NewGuid() : traceId,
                "Wbtoon.Worker",
                consumerName,
                nameof(ExecuteSafelyAsync),
                ex));
            throw;
        }
    }
}
