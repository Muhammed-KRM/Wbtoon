using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using StackExchange.Redis;
using Wbtoon.Application.Interfaces;
using Wbtoon.Domain.Enums;
using Wbtoon.Infrastructure.Persistence;

namespace Wbtoon.Infrastructure.Messaging;

public sealed class PipelineStateTracker(
    AppDbContext db,
    IPipelineProgressNotifier notifier,
    IDiagnosticTracer tracer,
    IConnectionMultiplexer? redis = null) : IPipelineStateTracker
{
    public async Task RecordHeartbeatAsync(
        Guid jobId,
        Guid userId,
        JobStatus status,
        int progressPercent,
        string stageMessage,
        CancellationToken ct = default)
    {
        var now = DateTimeOffset.UtcNow;
        var clamped = Math.Clamp(progressPercent, 0, 100);

        await db.TranslationJobs
            .Where(j => j.Id == jobId)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(j => j.Status, status)
                .SetProperty(j => j.ProgressPercent, clamped)
                .SetProperty(j => j.CurrentStageMessage, stageMessage)
                .SetProperty(j => j.LastHeartbeatAt, now), ct);

        if (redis is { IsConnected: true })
        {
            await redis.GetDatabase().StringSetAsync(
                $"wbtoon:hb:{jobId:N}",
                $"{status}:{clamped}:{now.ToUnixTimeSeconds()}",
                TimeSpan.FromSeconds(45));
        }

        await notifier.NotifyJobProgressAsync(jobId, userId, status.ToString(), clamped, stageMessage, ct);
    }

    public async Task MarkCompletedAsync(Guid jobId, Guid userId, string? modelUsed = null, CancellationToken ct = default)
    {
        var now = DateTimeOffset.UtcNow;
        await db.TranslationJobs
            .Where(j => j.Id == jobId)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(j => j.Status, JobStatus.Completed)
                .SetProperty(j => j.ProgressPercent, 100)
                .SetProperty(j => j.CurrentStageMessage, string.IsNullOrWhiteSpace(modelUsed) ? "Completed" : $"Completed ({modelUsed})")
                .SetProperty(j => j.LastHeartbeatAt, now)
                .SetProperty(j => j.CompletedAt, now), ct);

        await notifier.NotifyJobProgressAsync(jobId, userId, "Completed", 100, "Chapter translation completed.", ct);
    }

    public async Task MarkFailedAsync(Guid jobId, Guid userId, string errorMessage, CancellationToken ct = default)
    {
        var now = DateTimeOffset.UtcNow;
        var snippet = errorMessage.Length > 800 ? errorMessage[..800] : errorMessage;

        await db.TranslationJobs
            .Where(j => j.Id == jobId)
            .ExecuteUpdateAsync(setters => setters
                .SetProperty(j => j.Status, JobStatus.Failed)
                .SetProperty(j => j.ErrorMessage, snippet)
                .SetProperty(j => j.CurrentStageMessage, "Failed")
                .SetProperty(j => j.LastHeartbeatAt, now), ct);

        await notifier.NotifyJobProgressAsync(jobId, userId, "Failed", 0, snippet, ct);
    }

    public async Task<int> RecoverZombieJobsAsync(TimeSpan? staleThreshold = null, CancellationToken ct = default)
    {
        var threshold = staleThreshold ?? TimeSpan.FromSeconds(60);
        var cutoff = DateTimeOffset.UtcNow - threshold;

        var staleJobs = await db.TranslationJobs
            .Where(j =>
                !j.IsPaused &&
                j.Status != JobStatus.Completed &&
                j.Status != JobStatus.Failed &&
                ((j.LastHeartbeatAt != null && j.LastHeartbeatAt < cutoff) ||
                 (j.LastHeartbeatAt == null && j.CreatedAt < cutoff)))
            .ToListAsync(ct);

        if (staleJobs.Count == 0)
            return 0;

        var recoveredCount = 0;
        foreach (var job in staleJobs)
        {
            if (redis is { IsConnected: true } && await redis.GetDatabase().KeyExistsAsync($"wbtoon:hb:{job.Id:N}"))
                continue;

            job.RetryCount += 1;
            if (job.RetryCount <= 2)
            {
                job.Status = JobStatus.Queued;
                job.CurrentStageMessage = $"Recovered zombie job (retry #{job.RetryCount})";
                job.LastHeartbeatAt = DateTimeOffset.UtcNow;
            }
            else
            {
                job.Status = JobStatus.Failed;
                job.ErrorMessage = "Heartbeat lost across maximum retries; marked Failed by ZombieJobRecovery.";
                job.CurrentStageMessage = "Zombie timeout";
            }

            tracer.RecordStep(new FunctionStepRecord(
                job.TraceId == Guid.Empty ? Guid.NewGuid() : job.TraceId,
                "Wbtoon.Infrastructure",
                nameof(PipelineStateTracker),
                nameof(RecoverZombieJobsAsync),
                new { jobId = job.Id, job.RetryCount },
                null,
                new { newStatus = job.Status.ToString() },
                0));

            recoveredCount++;
        }

        if (recoveredCount > 0)
            await db.SaveChangesAsync(ct);

        return recoveredCount;
    }

    public async Task<IReadOnlyList<TranslationJobDto>> GetJobsAsync(Guid userId, int limit = 50, CancellationToken ct = default) =>
        await db.TranslationJobs.AsNoTracking()
            .Where(j => j.UserId == userId)
            .OrderByDescending(j => j.CreatedAt)
            .Take(Math.Clamp(limit, 1, 200))
            .Select(j => new TranslationJobDto(
                j.Id,
                j.ChapterId,
                j.Chapter != null && j.Chapter.Series != null ? j.Chapter.Series.Title : "Series",
                j.Chapter != null ? j.Chapter.ChapterNumber : 0,
                j.TraceId,
                j.Status,
                j.Profile,
                j.ProgressPercent,
                j.CurrentStageMessage,
                j.ErrorMessage,
                j.LastHeartbeatAt,
                j.RetryCount,
                j.IsPaused,
                j.CreatedAt,
                j.CompletedAt))
            .ToListAsync(ct);
}

public sealed class ZombieJobRecoveryService(
    IServiceScopeFactory scopeFactory,
    IDiagnosticTracer tracer) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(15));
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await using var scope = scopeFactory.CreateAsyncScope();
                var tracker = scope.ServiceProvider.GetRequiredService<IPipelineStateTracker>();
                await tracker.RecoverZombieJobsAsync(TimeSpan.FromSeconds(60), stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                tracer.RecordException(new ExceptionRecord(
                    Guid.NewGuid(),
                    "Wbtoon.Infrastructure",
                    nameof(ZombieJobRecoveryService),
                    nameof(ExecuteAsync),
                    ex));
            }
        }
    }
}
