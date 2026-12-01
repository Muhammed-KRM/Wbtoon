namespace Wbtoon.Application.Interfaces;

public interface IPipelineProgressNotifier
{
    Task NotifyJobProgressAsync(
        Guid jobId,
        Guid? userId,
        string stage,
        int percent,
        string message,
        CancellationToken ct = default);
}
