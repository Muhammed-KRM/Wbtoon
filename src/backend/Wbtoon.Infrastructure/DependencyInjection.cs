using FluentValidation;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using StackExchange.Redis;
using Wbtoon.Application.Interfaces;
using Wbtoon.Application.Services;
using Wbtoon.Application.Validators;
using Wbtoon.Infrastructure.AI;
using Wbtoon.Infrastructure.Diagnostics;
using Wbtoon.Infrastructure.Messaging;
using Wbtoon.Infrastructure.Persistence;
using Wbtoon.Infrastructure.Services;
using Wbtoon.Infrastructure.Storage;

namespace Wbtoon.Infrastructure;

public static class DependencyInjection
{
    public static IServiceCollection AddWbtoonInfrastructure(this IServiceCollection services, IConfiguration config, bool registerBackgroundLogFlusher = true)
    {
        var connStr = ResolveConnectionString(config);

        services.AddDbContext<AppDbContext>(opt =>
            opt.UseNpgsql(connStr, npgsql =>
            {
                npgsql.UseVector();
                npgsql.MigrationsAssembly(typeof(AppDbContext).Assembly.FullName);
            }));

        services.AddDbContext<LogDbContext>(opt =>
            opt.UseNpgsql(connStr, npgsql =>
            {
                npgsql.MigrationsAssembly(typeof(LogDbContext).Assembly.FullName);
            }));

        services.AddDataProtection();
        services.AddMemoryCache();
        services.AddHttpClient();
        services.AddHttpClient(PythonAiWorkerClient.HttpClientName, client =>
        {
            client.Timeout = TimeSpan.FromMinutes(10);
        });
        services.AddHttpClient("UnifiedLlm", client =>
        {
            client.Timeout = TimeSpan.FromMinutes(5);
        });

        services.AddSingleton<BoundedDiagnosticTracer>();
        services.AddSingleton<IDiagnosticTracer>(sp => sp.GetRequiredService<BoundedDiagnosticTracer>());
        services.AddScoped<IDiagnosticQueryService, DiagnosticQueryService>();

        services.AddValidatorsFromAssemblyContaining<AiProviderSettingsValidator>();
        services.AddScoped<IAiProviderSettingsService>(sp =>
            new AiProviderSettingsService(
                sp.GetRequiredService<AppDbContext>(),
                sp.GetRequiredService<Microsoft.AspNetCore.DataProtection.IDataProtectionProvider>(),
                sp.GetRequiredService<Microsoft.Extensions.Caching.Memory.IMemoryCache>(),
                sp.GetRequiredService<IConfiguration>(),
                sp.GetRequiredService<IHttpClientFactory>(),
                sp.GetRequiredService<IDiagnosticTracer>()));
        services.AddScoped<ILlmTranslationClient, UnifiedLlmClient>();
        services.AddScoped<IBatchLlmService, BatchLlmService>();

        services.AddSingleton<SafeLocalStorageProvider>(sp =>
            new SafeLocalStorageProvider(sp.GetRequiredService<IConfiguration>()));
        services.AddSingleton<IStorageProvider>(sp => sp.GetRequiredService<SafeLocalStorageProvider>());
        services.AddSingleton<MinioR2StorageProvider>(sp =>
            new MinioR2StorageProvider(sp.GetRequiredService<IConfiguration>()));
        services.AddSingleton<GoogleDriveStorageProvider>(sp =>
            new GoogleDriveStorageProvider(sp.GetRequiredService<IHttpClientFactory>(), sp.GetRequiredService<IConfiguration>()));
        services.AddSingleton<IStorageRouter, StorageRouter>();

        services.AddSingleton<IGlossaryGuardService, DeterministicGlossaryGuard>();
        services.AddScoped<IGlossaryService, GlossaryRetrievalService>();
        services.AddScoped<IPipelineStateTracker>(sp =>
            new PipelineStateTracker(
                sp.GetRequiredService<AppDbContext>(),
                sp.GetRequiredService<IPipelineProgressNotifier>(),
                sp.GetRequiredService<IDiagnosticTracer>(),
                sp.GetService<IConnectionMultiplexer>()));
        services.AddScoped<IBatchDownloadOrchestrator, BatchDownloadOrchestrator>();
        services.AddScoped<IChapterEditorStore, EfChapterEditorStore>();
        services.AddScoped<IChapterEditorExportService, ChapterEditorExportService>();
        services.AddScoped<ICreditLedgerStore, EfCreditLedgerStore>();
        services.AddScoped<ICreditLedgerService, CreditLedgerService>();
        services.AddScoped<IBrowserProxyService>(sp =>
            new BrowserProxyService(
                sp.GetRequiredService<IHttpClientFactory>(),
                sp.GetRequiredService<IPageTranslationService>(),
                sp.GetRequiredService<IDiagnosticTracer>()));
        services.AddSingleton<IBrowserSessionFrameNotifier, SignalRBrowserSessionFrameNotifier>();
        services.AddSingleton<ICdpSessionDriverFactory, ProcessCdpSessionDriverFactory>();
        services.AddSingleton<IBrowserSessionService>(sp =>
            new CdpBrowserSessionService(
                sp.GetRequiredService<IServiceScopeFactory>(),
                sp.GetRequiredService<IBrowserSessionFrameNotifier>(),
                sp.GetRequiredService<IDiagnosticTracer>(),
                sp.GetRequiredService<ICdpSessionDriverFactory>()));
        services.AddScoped<ConsumerFailureGuard>();

        services.AddScoped<IAiWorkerClient>(sp =>
            new PythonAiWorkerClient(
                sp.GetRequiredService<IHttpClientFactory>(),
                sp.GetRequiredService<IConfiguration>(),
                sp.GetRequiredService<IDiagnosticTracer>()));
        services.AddSingleton<IPipelineProgressNotifier, SignalRPipelineProgressNotifier>();
        services.AddScoped<IPageTranslationStore, EfPageTranslationStore>();
        services.AddScoped<IPageTranslationService>(sp =>
            new PageTranslationService(
                sp.GetRequiredService<IPageTranslationStore>(),
                sp.GetRequiredService<IAiWorkerClient>(),
                sp.GetRequiredService<ILlmTranslationClient>(),
                sp.GetRequiredService<IStorageProvider>(),
                sp.GetRequiredService<IDiagnosticTracer>(),
                sp.GetRequiredService<IPipelineProgressNotifier>(),
                sp.GetRequiredService<IAiProviderSettingsService>(),
                sp.GetRequiredService<IGlossaryService>(),
                sp.GetRequiredService<IGlossaryGuardService>(),
                sp.GetRequiredService<IStorageRouter>(),
                sp.GetRequiredService<IPipelineStateTracker>()));

        if (registerBackgroundLogFlusher)
        {
            services.AddHostedService<BackgroundLogFlushService>();
        }

        return services;
    }

    public static string ResolveConnectionString(IConfiguration config)
    {
        var explicitConn = config.GetConnectionString("DefaultConnection");
        if (!string.IsNullOrWhiteSpace(explicitConn))
            return explicitConn;

        var host = config["POSTGRES_HOST"] ?? "127.0.0.1";
        var port = config["POSTGRES_PORT"] ?? "5435";
        var db = config["POSTGRES_DB"] ?? "wbtoon";
        var user = config["POSTGRES_USER"] ?? "wbtoon_dev";
        var pass = config["POSTGRES_PASSWORD"] ?? "wbtoon_local_pg_2026";
        return $"Host={host};Port={port};Database={db};Username={user};Password={pass};Include Error Detail=true";
    }
}
