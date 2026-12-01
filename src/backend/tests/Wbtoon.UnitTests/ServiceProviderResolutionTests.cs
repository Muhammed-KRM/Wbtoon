using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Wbtoon.Application.Interfaces;
using Wbtoon.Infrastructure;

namespace Wbtoon.UnitTests;

public sealed class ServiceProviderResolutionTests
{
    [Fact]
    public void InfrastructureServices_ResolveWithoutAmbiguousConstructorErrors()
    {
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:DefaultConnection"] = "Host=127.0.0.1;Port=5435;Database=wbtoon;Username=u;Password=p"
            })
            .Build();

        var services = new ServiceCollection();
        services.AddLogging();
        services.AddSignalR();
        services.AddSingleton<IConfiguration>(config);
        services.AddWbtoonInfrastructure(config, registerBackgroundLogFlusher: false);

        using var sp = services.BuildServiceProvider();
        using var scope = sp.CreateScope();

        Assert.NotNull(scope.ServiceProvider.GetRequiredService<IDiagnosticTracer>());
        Assert.NotNull(scope.ServiceProvider.GetRequiredService<IDiagnosticQueryService>());
        Assert.NotNull(scope.ServiceProvider.GetRequiredService<IAiProviderSettingsService>());
        Assert.NotNull(scope.ServiceProvider.GetRequiredService<ILlmTranslationClient>());
        Assert.NotNull(scope.ServiceProvider.GetRequiredService<IStorageProvider>());
        Assert.NotNull(scope.ServiceProvider.GetRequiredService<IStorageRouter>());
        Assert.NotNull(scope.ServiceProvider.GetRequiredService<IGlossaryGuardService>());
        Assert.NotNull(scope.ServiceProvider.GetRequiredService<IGlossaryService>());
        Assert.NotNull(scope.ServiceProvider.GetRequiredService<IPipelineStateTracker>());
        Assert.NotNull(scope.ServiceProvider.GetRequiredService<IBatchDownloadOrchestrator>());
        Assert.NotNull(scope.ServiceProvider.GetRequiredService<IAiWorkerClient>());
        Assert.NotNull(scope.ServiceProvider.GetRequiredService<IPageTranslationService>());
    }
}
