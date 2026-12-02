using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Wbtoon.Application.Interfaces;
using Wbtoon.Domain.Entities;
using Wbtoon.Domain.Enums;
using Wbtoon.Infrastructure.Persistence;

namespace Wbtoon.Infrastructure.Services;

internal sealed class EfPageTranslationStore(AppDbContext db) : IPageTranslationStore
{
    public Task<ImageHashCache?> GetCacheAsync(string cacheKey, CancellationToken ct) =>
        db.ImageHashCaches.AsNoTracking().FirstOrDefaultAsync(x => x.CacheKey == cacheKey, ct);

    public async Task TouchCacheHitAsync(string cacheKey, DateTimeOffset hitAt, CancellationToken ct)
    {
        var existing = await db.ImageHashCaches.FirstOrDefaultAsync(x => x.CacheKey == cacheKey, ct);
        if (existing is not null)
        {
            existing.LastHitAt = hitAt;
            await db.SaveChangesAsync(ct);
        }
    }

    public async Task UpsertCacheAsync(ImageHashCache entry, CancellationToken ct)
    {
        var existing = await db.ImageHashCaches.FirstOrDefaultAsync(x => x.CacheKey == entry.CacheKey, ct);
        if (existing is null)
        {
            db.ImageHashCaches.Add(entry);
        }
        else
        {
            existing.DetectedBlocksJson = entry.DetectedBlocksJson;
            existing.TranslatedBlocksJson = entry.TranslatedBlocksJson;
            existing.RenderedStorageKey = entry.RenderedStorageKey;
            existing.LastHitAt = entry.LastHitAt;
        }
        await db.SaveChangesAsync(ct);
    }

    public async Task<Guid> EnsureUserAndSeriesAsync(
        Guid userId, string seriesTitle, string sourceLang, string targetLang, CancellationToken ct)
    {
        var info = await EnsureUserAndSeriesWithStorageAsync(userId, seriesTitle, sourceLang, targetLang, ct);
        return info.SeriesId;
    }

    public async Task<SeriesStorageInfo> EnsureUserAndSeriesWithStorageAsync(
        Guid userId, string seriesTitle, string sourceLang, string targetLang, CancellationToken ct)
    {
        if (!await db.Users.AnyAsync(u => u.Id == userId, ct))
        {
            db.Users.Add(new User
            {
                Id = userId,
                Email = $"user-{userId:N}@wbtoon.local",
                DisplayName = "Wbtoon User",
                PreferredTargetLang = targetLang
            });
        }

        var normalizedTitle = string.IsNullOrWhiteSpace(seriesTitle) ? "Untitled Series" : seriesTitle.Trim();
        var existing = await db.Series.FirstOrDefaultAsync(s => s.UserId == userId && s.Title == normalizedTitle, ct);
        if (existing is not null)
        {
            await db.SaveChangesAsync(ct);
            return new SeriesStorageInfo(existing.Id, existing.StorageTarget, existing.StorageFolderRef);
        }

        var series = new Series
        {
            Id = Guid.NewGuid(),
            UserId = userId,
            Title = normalizedTitle,
            SourceLang = sourceLang,
            TargetLang = targetLang,
            StorageTarget = StorageTargetType.LocalFolder
        };
        db.Series.Add(series);
        await db.SaveChangesAsync(ct);
        return new SeriesStorageInfo(series.Id, series.StorageTarget, series.StorageFolderRef);
    }

    public async Task<Guid> PersistCompletedChapterAsync(PersistChapterRecord record, CancellationToken ct)
    {
        var chapter = await db.Chapters
            .Include(c => c.Pages)
            .FirstOrDefaultAsync(c => c.SeriesId == record.SeriesId && c.ChapterNumber == record.ChapterNumber, ct);

        var baseOffset = Math.Max(0, record.PageIndexOffset);
        var incomingIndices = record.Pages.Select(p => baseOffset + p.PageIndex).ToHashSet();

        if (chapter is null)
        {
            chapter = new Chapter
            {
                Id = record.ChapterId,
                SeriesId = record.SeriesId,
                ChapterNumber = record.ChapterNumber,
                Title = $"{record.SeriesTitle} - Ch. {record.ChapterNumber}",
                Status = JobStatus.Completed,
                TotalPages = record.Pages.Count
            };
            db.Chapters.Add(chapter);
        }
        else if (record.AppendToChapter)
        {
            chapter.Status = JobStatus.Completed;
            var colliding = chapter.Pages.Where(p => incomingIndices.Contains(p.PageIndex)).ToList();
            if (colliding.Count > 0)
                db.ChapterPages.RemoveRange(colliding);
            var remainingCount = chapter.Pages.Count - colliding.Count;
            chapter.TotalPages = remainingCount + record.Pages.Count;
        }
        else
        {
            chapter.Status = JobStatus.Completed;
            chapter.TotalPages = record.Pages.Count;
            if (chapter.Pages.Count > 0)
                db.ChapterPages.RemoveRange(chapter.Pages);
        }

        foreach (var p in record.Pages)
        {
            db.ChapterPages.Add(new ChapterPage
            {
                Id = Guid.NewGuid(),
                ChapterId = chapter.Id,
                PageIndex = baseOffset + p.PageIndex,
                Sha256 = p.Sha256,
                Width = p.Width,
                Height = p.Height,
                RawStorageKey = p.RawStorageKey,
                TranslatedStorageKey = p.TranslatedStorageKey,
                TextLayersJson = p.TextLayersJson
            });
        }

        db.TranslationJobs.Add(new TranslationJob
        {
            Id = record.JobId,
            UserId = record.UserId,
            ChapterId = chapter.Id,
            TraceId = record.TraceId,
            Status = JobStatus.Completed,
            Profile = record.Profile,
            ModelSnapshotJson = JsonSerializer.Serialize(new { modelUsed = record.ModelUsed ?? "cached" }),
            ProgressPercent = 100,
            CurrentStageMessage = "Completed",
            CompletedAt = DateTimeOffset.UtcNow
        });

        await db.SaveChangesAsync(ct);
        return chapter.Id;
    }

    public async Task<IReadOnlyList<ChapterSummaryDto>> GetChaptersAsync(Guid userId, CancellationToken ct) =>
        await db.Chapters.AsNoTracking()
            .Where(c => c.Series != null && c.Series.UserId == userId)
            .OrderByDescending(c => c.CreatedAt)
            .Select(c => new ChapterSummaryDto(
                c.Id, c.SeriesId, c.Series!.Title, c.ChapterNumber, c.Title,
                c.Series.SourceLang, c.Series.TargetLang, c.Status.ToString(), c.TotalPages, c.CreatedAt))
            .ToListAsync(ct);

    public async Task<ChapterDetailDto?> GetChapterDetailAsync(Guid chapterId, CancellationToken ct)
    {
        var chapter = await db.Chapters.AsNoTracking()
            .Include(c => c.Series)
            .Include(c => c.Pages)
            .FirstOrDefaultAsync(c => c.Id == chapterId, ct);
        if (chapter is null || chapter.Series is null)
            return null;

        var pages = chapter.Pages.OrderBy(p => p.PageIndex)
            .Select(p => new TranslatedPageResultDto(
                p.PageIndex, p.Sha256, p.RawStorageKey, p.TranslatedStorageKey, p.TextLayersJson, p.Width, p.Height))
            .ToList();

        return new ChapterDetailDto(
            chapter.Id, chapter.SeriesId, chapter.Series.Title, chapter.ChapterNumber, chapter.Title,
            chapter.Series.SourceLang, chapter.Series.TargetLang, chapter.Status.ToString(), chapter.TotalPages, chapter.CreatedAt, pages);
    }
}
