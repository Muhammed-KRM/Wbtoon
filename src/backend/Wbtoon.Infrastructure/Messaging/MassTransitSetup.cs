using MassTransit;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Wbtoon.Domain.Enums;

namespace Wbtoon.Infrastructure.Messaging;

public sealed record ChapterTranslateCommand(
    Guid JobId,
    Guid UserId,
    Guid SeriesId,
    Guid ChapterId,
    Guid TraceId,
    string SourceLang,
    string TargetLang,
    TranslationQualityProfile Profile);

public sealed record GlossaryExtractCommand(
    Guid SeriesId,
    Guid TraceId,
    IReadOnlyList<GlossaryCandidateMessage> Candidates);

public sealed record GlossaryCandidateMessage(
    string SourceTerm,
    string TargetTerm,
    string Category);

public sealed record StorageSyncCommand(
    Guid SeriesId,
    Guid ChapterId,
    Guid TraceId,
    StorageTargetType TargetType,
    string? FolderRef,
    IReadOnlyList<string> StorageKeys);

public static class MassTransitSetup
{
    public static IServiceCollection AddWbtoonRabbitMq(
        this IServiceCollection services,
        IConfiguration config,
        Action<IBusRegistrationConfigurator>? configureConsumers = null)
    {
        services.AddMassTransit(bus =>
        {
            configureConsumers?.Invoke(bus);

            bus.UsingRabbitMq((context, cfg) =>
            {
                var host = config["RABBITMQ_HOST"] ?? Environment.GetEnvironmentVariable("RABBITMQ_HOST") ?? "127.0.0.1";
                var portText = config["RABBITMQ_PORT"] ?? Environment.GetEnvironmentVariable("RABBITMQ_PORT") ?? "5675";
                var port = ushort.TryParse(portText, out var parsed) ? parsed : (ushort)5675;
                var vhost = config["RABBITMQ_VHOST"] ?? Environment.GetEnvironmentVariable("RABBITMQ_VHOST") ?? "/";
                var user = config["RABBITMQ_USER"] ?? Environment.GetEnvironmentVariable("RABBITMQ_USER") ?? "wbtoon_mq";
                var pass = config["RABBITMQ_PASSWORD"]
                    ?? Environment.GetEnvironmentVariable("RABBITMQ_PASSWORD")
                    ?? config["RABBITMQ_PASS"]
                    ?? Environment.GetEnvironmentVariable("RABBITMQ_PASS")
                    ?? "wbtoon_local_rmq_2026";

                cfg.Host(host, port, vhost, h =>
                {
                    h.Username(user);
                    h.Password(pass);
                });

                cfg.UseMessageRetry(r => r.Exponential(
                    retryLimit: 3,
                    minInterval: TimeSpan.FromSeconds(2),
                    maxInterval: TimeSpan.FromSeconds(30),
                    intervalDelta: TimeSpan.FromSeconds(5)));

                cfg.ConfigureEndpoints(context);
            });
        });

        return services;
    }
}
