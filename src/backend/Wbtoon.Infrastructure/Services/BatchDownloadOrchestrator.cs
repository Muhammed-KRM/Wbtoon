using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Wbtoon.Application.Interfaces;
using Wbtoon.Domain.Entities;
using Wbtoon.Domain.Enums;
using Wbtoon.Infrastructure.Persistence;

namespace Wbtoon.Infrastructure.Services;

public sealed class BatchDownloadOrchestrator(
    AppDbContext db,
    IDiagnosticTracer tracer) : IBatchDownloadOrchestrator
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public async Task<IReadOnlyList<DownloadQueueItemDto>> EnqueueAsync(
        Guid userId,
        EnqueueDownloadsRequest request,
        CancellationToken ct = default)
    {
        if (request.Chapters is null || request.Chapters.Count == 0)
            return [];

        var traceId = tracer.StartTrace("BatchDownload.Enqueue", "api", userId);
        var now = DateTimeOffset.UtcNow;

        if (!await db.Users.AnyAsync(u => u.Id == userId, ct))
        {
            db.Users.Add(new User
            {
                Id = userId,
                Email = $"user-{userId:N}@wbtoon.local",
                DisplayName = "Wbtoon User",
                PreferredTargetLang = "tr"
            });
        }

        var created = new List<DownloadQueueItem>(request.Chapters.Count);
        foreach (var item in request.Chapters)
        {
            var title = string.IsNullOrWhiteSpace(item.SeriesTitle) ? "Untitled Series" : item.SeriesTitle.Trim();
            var series = await db.Series.FirstOrDefaultAsync(s => s.UserId == userId && s.Title == title, ct);
            if (series is null)
            {
                series = new Series
                {
                    Id = Guid.NewGuid(),
                    UserId = userId,
                    Title = title,
                    SourceLang = "ko",
                    TargetLang = "tr",
                    SourceUrl = item.SourceUrl,
                    StorageTarget = StorageTargetType.LocalFolder
                };
                db.Series.Add(series);
            }

            var chapter = await db.Chapters.FirstOrDefaultAsync(
                c => c.SeriesId == series.Id && c.ChapterNumber == item.ChapterNumber, ct);
            if (chapter is null)
            {
                chapter = new Chapter
                {
                    Id = Guid.NewGuid(),
                    SeriesId = series.Id,
                    ChapterNumber = item.ChapterNumber,
                    Title = $"{title} - Ch. {item.ChapterNumber}",
                    SourceUrl = item.SourceUrl,
                    Status = JobStatus.Queued
                };
                db.Chapters.Add(chapter);
            }

            var queueItem = new DownloadQueueItem
            {
                Id = Guid.NewGuid(),
                UserId = userId,
                SeriesId = series.Id,
                SeriesTitle = title,
                ChapterId = chapter.Id,
                ChapterNumber = item.ChapterNumber,
                SourceUrl = item.SourceUrl,
                PageUrlsJson = JsonSerializer.Serialize(item.PageUrls ?? [], JsonOptions),
                CaptureMode = string.IsNullOrWhiteSpace(item.CaptureMode) ? "dom_network" : item.CaptureMode.Trim(),
                Status = "Queued",
                RetryCount = 0,
                IsPaused = false,
                CreatedAt = now,
                UpdatedAt = now
            };
            db.DownloadQueueItems.Add(queueItem);
            created.Add(queueItem);
        }

        await db.SaveChangesAsync(ct);
        tracer.RecordStep(new FunctionStepRecord(
            traceId, "Wbtoon.Infrastructure", nameof(BatchDownloadOrchestrator), nameof(EnqueueAsync),
            new { userId, count = created.Count }, null, new { enqueued = created.Count }, 0));
        tracer.CompleteTrace(traceId, "Success", 0);

        return created.Select(ToDto).ToList();
    }

    public async Task<IReadOnlyList<DownloadQueueItemDto>> GetQueueAsync(
        Guid userId,
        int limit = 100,
        CancellationToken ct = default) =>
        await db.DownloadQueueItems.AsNoTracking()
            .Where(q => q.UserId == userId)
            .OrderByDescending(q => q.CreatedAt)
            .Take(Math.Clamp(limit, 1, 500))
            .Select(q => new DownloadQueueItemDto(
                q.Id, q.SeriesId, q.SeriesTitle, q.ChapterId, q.ChapterNumber,
                q.SourceUrl, q.CaptureMode, q.Status, q.RetryCount, q.IsPaused,
                q.LastError, q.CreatedAt, q.UpdatedAt))
            .ToListAsync(ct);

    public async Task<DownloadQueueItemDto?> PauseAsync(Guid userId, Guid itemId, CancellationToken ct = default)
    {
        var item = await db.DownloadQueueItems.FirstOrDefaultAsync(q => q.Id == itemId && q.UserId == userId, ct);
        if (item is null)
            return null;

        item.IsPaused = true;
        item.Status = "Paused";
        item.UpdatedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);
        return ToDto(item);
    }

    public async Task<DownloadQueueItemDto?> ResumeAsync(Guid userId, Guid itemId, CancellationToken ct = default)
    {
        var item = await db.DownloadQueueItems.FirstOrDefaultAsync(q => q.Id == itemId && q.UserId == userId, ct);
        if (item is null)
            return null;

        item.IsPaused = false;
        item.Status = "Queued";
        item.UpdatedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);
        return ToDto(item);
    }

    public async Task<DownloadQueueItemDto?> RetryAsync(Guid userId, Guid itemId, CancellationToken ct = default)
    {
        var item = await db.DownloadQueueItems.FirstOrDefaultAsync(q => q.Id == itemId && q.UserId == userId, ct);
        if (item is null)
            return null;

        item.IsPaused = false;
        item.Status = "Queued";
        item.RetryCount += 1;
        item.LastError = null;
        item.UpdatedAt = DateTimeOffset.UtcNow;
        await db.SaveChangesAsync(ct);
        return ToDto(item);
    }

    private static DownloadQueueItemDto ToDto(DownloadQueueItem q) =>
        new(q.Id, q.SeriesId, q.SeriesTitle, q.ChapterId, q.ChapterNumber,
            q.SourceUrl, q.CaptureMode, q.Status, q.RetryCount, q.IsPaused,
            q.LastError, q.CreatedAt, q.UpdatedAt);
}
