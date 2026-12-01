using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Wbtoon.Domain.Entities;

namespace Wbtoon.Infrastructure.Persistence;

public sealed class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    public DbSet<User> Users => Set<User>();
    public DbSet<Series> Series => Set<Series>();
    public DbSet<Chapter> Chapters => Set<Chapter>();
    public DbSet<ChapterPage> ChapterPages => Set<ChapterPage>();
    public DbSet<GlossaryTerm> GlossaryTerms => Set<GlossaryTerm>();
    public DbSet<TranslationJob> TranslationJobs => Set<TranslationJob>();
    public DbSet<DownloadQueueItem> DownloadQueueItems => Set<DownloadQueueItem>();
    public DbSet<ImageHashCache> ImageHashCaches => Set<ImageHashCache>();
    public DbSet<AiProviderConfig> AiProviderConfigs => Set<AiProviderConfig>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.HasPostgresExtension("vector");
        modelBuilder.HasPostgresExtension("pg_trgm");

        modelBuilder.Entity<User>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).ValueGeneratedNever();
            e.HasIndex(x => x.Email).IsUnique();
            e.Property(x => x.Email).HasMaxLength(256);
            e.Property(x => x.PreferredTargetLang).HasMaxLength(16);
        });

        modelBuilder.Entity<Series>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).ValueGeneratedNever();
            e.Property(x => x.Title).HasMaxLength(300);
            e.Property(x => x.SourceLang).HasMaxLength(16);
            e.Property(x => x.TargetLang).HasMaxLength(16);
            e.HasOne(x => x.User).WithMany(u => u.SeriesList).HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<Chapter>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).ValueGeneratedNever();
            e.Property(x => x.Title).HasMaxLength(300);
            e.HasOne(x => x.Series).WithMany(s => s.Chapters).HasForeignKey(x => x.SeriesId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<ChapterPage>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).ValueGeneratedNever();
            e.Property(x => x.Sha256).HasMaxLength(64);
            e.Property(x => x.TextLayersJson).HasColumnType("jsonb");
            e.HasIndex(x => new { x.ChapterId, x.PageIndex }).IsUnique();
            e.HasOne(x => x.Chapter).WithMany(c => c.Pages).HasForeignKey(x => x.ChapterId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<GlossaryTerm>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).ValueGeneratedNever();
            e.Property(x => x.SourceTerm).HasMaxLength(200);
            e.Property(x => x.TargetTerm).HasMaxLength(200);
            var embeddingComparer = new ValueComparer<float[]?>(
                (a, b) => a == b || (a != null && b != null && a.SequenceEqual(b)),
                v => v == null ? 0 : v.Aggregate(0, (acc, f) => HashCode.Combine(acc, f.GetHashCode())),
                v => v == null ? null : v.ToArray());

            e.Property(x => x.Embedding)
                .HasColumnType("vector(384)")
                .HasConversion(
                    v => v == null ? null : new Pgvector.Vector(v),
                    v => v == null ? null : v.ToArray())
                .Metadata.SetValueComparer(embeddingComparer);
            e.HasIndex(x => new { x.SeriesId, x.SourceTerm }).IsUnique();
            e.HasOne(x => x.Series).WithMany(s => s.GlossaryTerms).HasForeignKey(x => x.SeriesId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<TranslationJob>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).ValueGeneratedNever();
            e.Property(x => x.ModelSnapshotJson).HasColumnType("jsonb");
            e.HasIndex(x => x.TraceId);
            e.HasIndex(x => new { x.Status, x.LastHeartbeatAt });
            e.HasOne(x => x.Chapter).WithMany(c => c.Jobs).HasForeignKey(x => x.ChapterId).OnDelete(DeleteBehavior.Cascade);
        });

        modelBuilder.Entity<DownloadQueueItem>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).ValueGeneratedNever();
            e.Property(x => x.SeriesTitle).HasMaxLength(300);
            e.Property(x => x.PageUrlsJson).HasColumnType("jsonb");
            e.HasIndex(x => new { x.UserId, x.Status });
        });

        modelBuilder.Entity<ImageHashCache>(e =>
        {
            e.HasKey(x => x.CacheKey);
            e.Property(x => x.CacheKey).HasMaxLength(128);
            e.Property(x => x.Sha256).HasMaxLength(64);
            e.Property(x => x.DetectedBlocksJson).HasColumnType("jsonb");
            e.Property(x => x.TranslatedBlocksJson).HasColumnType("jsonb");
        });

        modelBuilder.Entity<AiProviderConfig>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).ValueGeneratedNever();
            e.HasIndex(x => x.UserId).IsUnique();
        });
    }
}
