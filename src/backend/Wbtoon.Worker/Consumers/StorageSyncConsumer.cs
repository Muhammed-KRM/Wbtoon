using MassTransit;
using Wbtoon.Application.Interfaces;
using Wbtoon.Infrastructure.Messaging;

namespace Wbtoon.Worker.Consumers;

public sealed class StorageSyncConsumer(
    IStorageRouter storageRouter,
    ConsumerFailureGuard failureGuard,
    IDiagnosticTracer tracer) : IConsumer<StorageSyncCommand>
{
    public async Task Consume(ConsumeContext<StorageSyncCommand> context)
    {
        var msg = context.Message;
        await failureGuard.ExecuteSafelyAsync(msg.TraceId, nameof(StorageSyncConsumer), async () =>
        {
            var synced = 0;
            foreach (var key in msg.StorageKeys)
            {
                await using var readStream = await storageRouter.OpenReadAsync(key, null, context.CancellationToken);
                var bareKey = key.Contains("://", StringComparison.Ordinal)
                    ? key[(key.IndexOf("://", StringComparison.Ordinal) + 3)..]
                    : key;
                await storageRouter.SaveAsync(msg.TargetType, msg.FolderRef, bareKey, readStream, "image/png", context.CancellationToken);
                synced++;
            }

            tracer.RecordStep(new FunctionStepRecord(
                msg.TraceId, "Wbtoon.Worker", nameof(StorageSyncConsumer), nameof(Consume),
                new { msg.SeriesId, msg.TargetType, keyCount = msg.StorageKeys.Count }, null, new { synced }, 0));
        }, context.CancellationToken);
    }
}
