using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Wbtoon.Application.Interfaces;
using Wbtoon.Domain.Enums;
using Wbtoon.Infrastructure.AI;
using Wbtoon.Infrastructure.Diagnostics;
using Wbtoon.Infrastructure.Persistence;

namespace Wbtoon.IntegrationTests;

public sealed class AiSettingsAndLiveProxyIntegrationTests
{
    private const string ConnStr =
        "Host=127.0.0.1;Port=5435;Database=wbtoon;Username=wbtoon_dev;Password=wbtoon_local_pg_2026;Include Error Detail=true";

    [Fact]
    public async Task SettingsService_PersistsEncryptedConfigToPostgres_AndMasksGetDto()
    {
        var services = new ServiceCollection();
        services.AddDbContext<AppDbContext>(opt => opt.UseNpgsql(ConnStr, n => n.UseVector()));
        services.AddDbContext<LogDbContext>(opt => opt.UseNpgsql(ConnStr));
        services.AddDataProtection();
        services.AddMemoryCache();
        services.AddHttpClient();
        await using var sp = services.BuildServiceProvider();

        var tracer = new BoundedDiagnosticTracer();
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ANTIGRAVITY_PROXY_URL"] = "http://127.0.0.1:8045/v1",
                ["ANTIGRAVITY_PROXY_KEY"] = "sk-test-seed-key-9876543210"
            })
            .Build();

        using var scope = sp.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var sut = new AiProviderSettingsService(
            db,
            sp.GetRequiredService<IDataProtectionProvider>(),
            sp.GetRequiredService<IMemoryCache>(),
            config,
            sp.GetRequiredService<IHttpClientFactory>(),
            tracer);

        var testUserId = Guid.NewGuid();
        var dto = await sut.GetSettingsAsync(testUserId);

        Assert.False(dto.AllowFallbackToSecondaryProvider);
        Assert.Equal("gemini-3.8-flash-tiered", dto.Stages[PipelineStageType.LiveLlm].ModelId);
        Assert.Equal("****3210", dto.Providers[AiProviderNames.Antigravity].MaskedApiKey);

        var storedRow = await db.AiProviderConfigs.AsNoTracking().SingleAsync(x => x.UserId == testUserId);
        Assert.DoesNotContain("sk-test-seed-key-9876543210", storedRow.SettingsEncryptedJson);

        await db.AiProviderConfigs.Where(x => x.UserId == testUserId).ExecuteDeleteAsync();
    }
}
