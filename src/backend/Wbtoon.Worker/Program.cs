using Wbtoon.Infrastructure;
using Wbtoon.Infrastructure.Messaging;
using Wbtoon.Worker;
using Wbtoon.Worker.Consumers;

var builder = Host.CreateApplicationBuilder(args);
builder.Services.AddWbtoonInfrastructure(builder.Configuration);
builder.Services.AddWbtoonRabbitMq(builder.Configuration, bus =>
{
    bus.AddConsumer<ChapterTranslateConsumer>();
    bus.AddConsumer<GlossaryExtractConsumer>();
    bus.AddConsumer<StorageSyncConsumer>();
});
builder.Services.AddHostedService<ZombieJobRecoveryService>();
builder.Services.AddHostedService<Worker>();

var host = builder.Build();
host.Run();
