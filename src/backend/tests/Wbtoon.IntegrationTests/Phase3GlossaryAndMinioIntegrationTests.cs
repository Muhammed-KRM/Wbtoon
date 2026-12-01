using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Wbtoon.Application.Interfaces;
using Wbtoon.Domain.Entities;
using Wbtoon.Domain.Enums;
using Wbtoon.Infrastructure.Diagnostics;
using Wbtoon.Infrastructure.Messaging;
using Wbtoon.Infrastructure.Persistence;
using Wbtoon.Infrastructure.Services;
using Wbtoon.Infrastructure.Storage;

namespace Wbtoon.IntegrationTests;

public sealed class Phase3GlossaryAndMinioIntegrationTests
{
    private const string ConnStr =
        "Host=127.0.0.1;Port=5435;Database=wbtoon;Username=wbtoon_dev;Password=wbtoon_local_pg_2026;Include Error Detail=true";

    [Fact]
    public async Task GlossaryBatchAndZombieRecovery_PersistAndRecoverInPostgres()
    {
        var services = new ServiceCollection();
        services.AddDbContext<AppDbContext>(opt => opt.UseNpgsql(ConnStr, n => n.UseVector()));
        await using var sp = services.BuildServiceProvider();
        using var scope = sp.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();

        var userId = Guid.NewGuid();
        var glossarySvc = new GlossaryRetrievalService(db);
        var tracer = new BoundedDiagnosticTracer();
        var tracker = new PipelineStateTracker(db, NullPipelineProgressNotifier.Instance, tracer);
        var queueSvc = new BatchDownloadOrchestrator(db, tracer);

        try
        {
            var series = await glossarySvc.CreateOrUpdateSeriesAsync(userId, new CreateOrUpdateSeriesRequest(
                "Test Phase3 Series", "ko", "tr", StorageTarget: StorageTargetType.CloudR2Minio));

            await glossarySvc.UpsertTermAsync(series.Id, new UpsertGlossaryTermRequest(
                "Mount Hua", "Hua Dağı", "Place", IsLocked: true, Embedding: Enumerable.Repeat(0.1f, 384).ToArray()));

            var relevant = await glossarySvc.RetrieveRelevantTermsAsync(
                series.Id, ["Mount Hua elders gathered."], 20);
            Assert.Equal("Hua Dağı", relevant["Mount Hua"]);

            var queued = await queueSvc.EnqueueAsync(userId, new EnqueueDownloadsRequest(
                [new EnqueueChapterDownloadItem(series.Title, 10, "https://example.org/ch-10")]));
            Assert.Single(queued);

            var paused = await queueSvc.PauseAsync(userId, queued[0].Id);
            Assert.True(paused?.IsPaused);
            var resumed = await queueSvc.ResumeAsync(userId, queued[0].Id);
            Assert.Equal("Queued", resumed?.Status);

            var zombieJobId = Guid.NewGuid();
            db.TranslationJobs.Add(new TranslationJob
            {
                Id = zombieJobId,
                UserId = userId,
                ChapterId = queued[0].ChapterId,
                TraceId = Guid.NewGuid(),
                Status = JobStatus.Translating,
                LastHeartbeatAt = DateTimeOffset.UtcNow.AddMinutes(-5)
            });
            await db.SaveChangesAsync();

            var recovered = await tracker.RecoverZombieJobsAsync(TimeSpan.FromSeconds(30));
            Assert.True(recovered >= 1);
            var refreshed = await db.TranslationJobs.AsNoTracking().SingleAsync(j => j.Id == zombieJobId);
            Assert.Equal(JobStatus.Queued, refreshed.Status);
            Assert.Equal(1, refreshed.RetryCount);
        }
        finally
        {
            await db.DownloadQueueItems.Where(x => x.UserId == userId).ExecuteDeleteAsync();
            await db.Users.Where(u => u.Id == userId).ExecuteDeleteAsync();
        }
    }

    [Fact]
    public async Task MinioStorageProvider_StreamsUploadAndReadBackAgainstLiveMinio()
    {
        var envValues = LoadDotEnvFromParents();
        envValues.TryAdd("MINIO_ENDPOINT", "127.0.0.1:9020");
        envValues.TryAdd("MINIO_BUCKET", "wbtoon-media");

        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(envValues!)
            .Build();

        var minio = new MinioR2StorageProvider(config);
        var key = $"integration-tests/{Guid.NewGuid():N}/panel.txt";
        await using var input = new MemoryStream("wbtoon-minio-stream-ok"u8.ToArray());

        var storedKey = await minio.SaveAsync(key, input, "text/plain");
        Assert.Equal(key, storedKey);
        Assert.True(await minio.ExistsAsync(storedKey));

        await using var readStream = await minio.OpenReadAsync(storedKey);
        using var reader = new StreamReader(readStream);
        Assert.Equal("wbtoon-minio-stream-ok", await reader.ReadToEndAsync());
    }

    private static Dictionary<string, string?> LoadDotEnvFromParents()
    {
        var dict = new Dictionary<string, string?>(StringComparer.OrdinalIgnoreCase);
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null)
        {
            var envPath = Path.Combine(dir.FullName, ".env");
            if (File.Exists(envPath))
            {
                foreach (var line in File.ReadAllLines(envPath))
                {
                    if (string.IsNullOrWhiteSpace(line) || line.TrimStart().StartsWith('#'))
                        continue;
                    var idx = line.IndexOf('=');
                    if (idx > 0)
                        dict[line[..idx].Trim()] = line[(idx + 1)..].Trim();
                }
                break;
            }
            dir = dir.Parent;
        }
        return dict;
    }
}
