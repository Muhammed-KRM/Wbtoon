using Microsoft.EntityFrameworkCore;
using Wbtoon.Application.Interfaces;
using Wbtoon.Application.Services;
using Wbtoon.Domain.Entities;
using Wbtoon.Infrastructure.Persistence;

namespace Wbtoon.Infrastructure.Services;

public sealed class GlossaryRetrievalService(AppDbContext db) : IGlossaryService
{
    public async Task<IReadOnlyList<SeriesDto>> GetSeriesListAsync(Guid userId, CancellationToken ct = default) =>
        await db.Series.AsNoTracking()
            .Where(s => s.UserId == userId)
            .OrderByDescending(s => s.CreatedAt)
            .Select(s => new SeriesDto(
                s.Id,
                s.Title,
                s.SourceLang,
                s.TargetLang,
                s.SourceUrl,
                s.StorageTarget,
                s.StorageFolderRef,
                s.Chapters.Count,
                s.GlossaryTerms.Count,
                s.CreatedAt))
            .ToListAsync(ct);

    public async Task<SeriesDto> CreateOrUpdateSeriesAsync(
        Guid userId,
        CreateOrUpdateSeriesRequest request,
        CancellationToken ct = default)
    {
        if (!await db.Users.AnyAsync(u => u.Id == userId, ct))
        {
            db.Users.Add(new User
            {
                Id = userId,
                Email = $"user-{userId:N}@wbtoon.local",
                DisplayName = "Wbtoon User",
                PreferredTargetLang = request.TargetLang
            });
        }

        var normalizedTitle = string.IsNullOrWhiteSpace(request.Title) ? "Untitled Series" : request.Title.Trim();
        var existing = await db.Series
            .Include(s => s.Chapters)
            .Include(s => s.GlossaryTerms)
            .FirstOrDefaultAsync(s => s.UserId == userId && s.Title == normalizedTitle, ct);

        if (existing is null)
        {
            existing = new Series
            {
                Id = Guid.NewGuid(),
                UserId = userId,
                Title = normalizedTitle,
                SourceLang = request.SourceLang,
                TargetLang = request.TargetLang,
                SourceUrl = request.SourceUrl,
                StorageTarget = request.StorageTarget,
                StorageFolderRef = request.StorageFolderRef
            };
            db.Series.Add(existing);
        }
        else
        {
            existing.SourceLang = request.SourceLang;
            existing.TargetLang = request.TargetLang;
            if (!string.IsNullOrWhiteSpace(request.SourceUrl))
                existing.SourceUrl = request.SourceUrl.Trim();
            existing.StorageTarget = request.StorageTarget;
            existing.StorageFolderRef = request.StorageFolderRef;
        }

        await db.SaveChangesAsync(ct);
        return ToSeriesDto(existing);
    }

    public async Task<SeriesDto?> UpdateSeriesStorageAsync(
        Guid userId,
        Guid seriesId,
        UpdateSeriesStorageRequest request,
        CancellationToken ct = default)
    {
        var series = await db.Series
            .Include(s => s.Chapters)
            .Include(s => s.GlossaryTerms)
            .FirstOrDefaultAsync(s => s.Id == seriesId && s.UserId == userId, ct);

        if (series is null)
            return null;

        series.StorageTarget = request.StorageTarget;
        series.StorageFolderRef = string.IsNullOrWhiteSpace(request.StorageFolderRef)
            ? null
            : request.StorageFolderRef.Trim();
        await db.SaveChangesAsync(ct);

        return ToSeriesDto(series);
    }

    public async Task<IReadOnlyList<GlossaryTermDto>> GetTermsAsync(
        Guid seriesId,
        string? search = null,
        CancellationToken ct = default)
    {
        var query = db.GlossaryTerms.AsNoTracking().Where(t => t.SeriesId == seriesId);
        if (!string.IsNullOrWhiteSpace(search))
        {
            var term = search.Trim();
            query = query.Where(t =>
                EF.Functions.ILike(t.SourceTerm, $"%{term}%") ||
                EF.Functions.ILike(t.TargetTerm, $"%{term}%"));
        }

        return await query
            .OrderByDescending(t => t.IsLocked)
            .ThenBy(t => t.SourceTerm)
            .Select(t => new GlossaryTermDto(
                t.Id,
                t.SeriesId,
                t.SourceTerm,
                t.TargetTerm,
                t.Category,
                t.ToneOrNotes,
                t.IsLocked,
                t.Embedding != null,
                t.UpdatedAt))
            .ToListAsync(ct);
    }

    public async Task<GlossaryTermDto> UpsertTermAsync(
        Guid seriesId,
        UpsertGlossaryTermRequest request,
        CancellationToken ct = default)
    {
        var source = request.SourceTerm.Trim();
        var target = request.TargetTerm.Trim();
        var category = string.IsNullOrWhiteSpace(request.Category) ? "Character" : request.Category.Trim();

        var existing = await db.GlossaryTerms
            .FirstOrDefaultAsync(t => t.SeriesId == seriesId && t.SourceTerm == source, ct);

        if (existing is null)
        {
            existing = new GlossaryTerm
            {
                Id = Guid.NewGuid(),
                SeriesId = seriesId,
                SourceTerm = source,
                TargetTerm = target,
                Category = category,
                ToneOrNotes = request.ToneOrNotes?.Trim(),
                IsLocked = request.IsLocked,
                Embedding = request.Embedding,
                UpdatedAt = DateTimeOffset.UtcNow
            };
            db.GlossaryTerms.Add(existing);
        }
        else
        {
            existing.TargetTerm = target;
            existing.Category = category;
            existing.ToneOrNotes = request.ToneOrNotes?.Trim();
            existing.IsLocked = request.IsLocked || existing.IsLocked;
            if (request.Embedding is not null)
                existing.Embedding = request.Embedding;
            existing.UpdatedAt = DateTimeOffset.UtcNow;
        }

        await db.SaveChangesAsync(ct);
        return ToTermDto(existing);
    }

    public async Task<bool> DeleteTermAsync(Guid seriesId, Guid termId, CancellationToken ct = default)
    {
        var deleted = await db.GlossaryTerms
            .Where(t => t.SeriesId == seriesId && t.Id == termId)
            .ExecuteDeleteAsync(ct);
        return deleted > 0;
    }

    public async Task<int> ImportTermsAsync(
        Guid seriesId,
        IReadOnlyList<GlossaryImportTermDto> terms,
        CancellationToken ct = default)
    {
        var count = 0;
        foreach (var item in terms)
        {
            if (string.IsNullOrWhiteSpace(item.SourceTerm) || string.IsNullOrWhiteSpace(item.TargetTerm))
                continue;
            await UpsertTermAsync(
                seriesId,
                new UpsertGlossaryTermRequest(
                    item.SourceTerm,
                    item.TargetTerm,
                    item.Category,
                    item.ToneOrNotes,
                    item.IsLocked),
                ct);
            count++;
        }
        return count;
    }

    public async Task<IReadOnlyDictionary<string, string>> RetrieveRelevantTermsAsync(
        Guid seriesId,
        IReadOnlyList<string> sourceLines,
        int maxTerms = 40,
        float[]? queryEmbedding = null,
        CancellationToken ct = default)
    {
        var allTerms = await db.GlossaryTerms.AsNoTracking()
            .Where(t => t.SeriesId == seriesId)
            .ToListAsync(ct);

        if (allTerms.Count == 0)
            return new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        var joinedText = string.Join(" \n ", sourceLines.Where(l => !string.IsNullOrWhiteSpace(l)));
        var ranked = RankTermsHybridRrf(allTerms, joinedText, maxTerms, queryEmbedding);
        return ranked.ToDictionary(t => t.SourceTerm, t => t.TargetTerm, StringComparer.OrdinalIgnoreCase);
    }

    public static IReadOnlyList<GlossaryTerm> RankTermsHybridRrf(
        IReadOnlyList<GlossaryTerm> terms,
        string sourceText,
        int maxTerms,
        float[]? queryEmbedding = null)
    {
        if (terms.Count == 0 || maxTerms <= 0)
            return [];

        // Exact + trigram lexical scores
        var lexicalRanked = terms
            .Select(t => new
            {
                Term = t,
                Score = (DeterministicGlossaryGuard.ContainsSourceTerm(sourceText, t.SourceTerm) ? 10.0 : 0.0)
                    + ComputeTrigramOverlap(sourceText, t.SourceTerm)
            })
            .OrderByDescending(x => x.Score)
            .ThenByDescending(x => x.Term.IsLocked)
            .ToList();

        // Optional vector cosine similarity ranking (used when embeddings are attached)
        var vectorRanks = new Dictionary<Guid, int>();
        if (queryEmbedding is { Length: > 0 })
        {
            var vecOrdered = terms
                .Where(t => t.Embedding is { Length: > 0 } && t.Embedding.Length == queryEmbedding.Length)
                .Select(t => new { t.Id, Sim = CosineSimilarity(queryEmbedding, t.Embedding!) })
                .OrderByDescending(x => x.Sim)
                .ToList();
            for (var i = 0; i < vecOrdered.Count; i++)
                vectorRanks[vecOrdered[i].Id] = i + 1;
        }

        const double k = 60.0;
        var rrfScores = new Dictionary<Guid, double>(terms.Count);
        for (var i = 0; i < lexicalRanked.Count; i++)
        {
            var item = lexicalRanked[i];
            var rrf = (item.Score > 0 ? 1.0 / (k + i + 1) : 0.0);
            if (vectorRanks.TryGetValue(item.Term.Id, out var vecRank))
                rrf += 1.0 / (k + vecRank);
            if (item.Term.IsLocked)
                rrf += DeterministicGlossaryGuard.ContainsSourceTerm(sourceText, item.Term.SourceTerm) ? 0.5 : 0.05;
            rrfScores[item.Term.Id] = rrf;
        }

        return terms
            .OrderByDescending(t => rrfScores.GetValueOrDefault(t.Id))
            .ThenByDescending(t => t.IsLocked)
            .ThenBy(t => t.SourceTerm, StringComparer.OrdinalIgnoreCase)
            .Take(maxTerms)
            .ToList();
    }

    private static double ComputeTrigramOverlap(string haystack, string needle)
    {
        if (string.IsNullOrWhiteSpace(haystack) || string.IsNullOrWhiteSpace(needle))
            return 0.0;
        var a = BuildTrigrams(haystack.ToLowerInvariant());
        var b = BuildTrigrams(needle.ToLowerInvariant());
        if (a.Count == 0 || b.Count == 0)
            return 0.0;
        var inter = b.Count(a.Contains);
        return (double)inter / b.Count;
    }

    private static HashSet<string> BuildTrigrams(string s)
    {
        var padded = $"  {s} ";
        var set = new HashSet<string>(StringComparer.Ordinal);
        for (var i = 0; i <= padded.Length - 3; i++)
            set.Add(padded.Substring(i, 3));
        return set;
    }

    private static double CosineSimilarity(float[] a, float[] b)
    {
        double dot = 0, normA = 0, normB = 0;
        for (var i = 0; i < a.Length; i++)
        {
            dot += a[i] * b[i];
            normA += a[i] * a[i];
            normB += b[i] * b[i];
        }
        var denom = Math.Sqrt(normA) * Math.Sqrt(normB);
        return denom <= 1e-9 ? 0.0 : dot / denom;
    }

    private static SeriesDto ToSeriesDto(Series s) =>
        new(s.Id, s.Title, s.SourceLang, s.TargetLang, s.SourceUrl, s.StorageTarget, s.StorageFolderRef,
            s.Chapters.Count, s.GlossaryTerms.Count, s.CreatedAt);

    private static GlossaryTermDto ToTermDto(GlossaryTerm t) =>
        new(t.Id, t.SeriesId, t.SourceTerm, t.TargetTerm, t.Category, t.ToneOrNotes, t.IsLocked, t.Embedding != null, t.UpdatedAt);
}
