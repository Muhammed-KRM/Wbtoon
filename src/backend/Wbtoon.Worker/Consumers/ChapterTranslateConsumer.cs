using MassTransit;
using Microsoft.EntityFrameworkCore;
using Wbtoon.Application.Interfaces;
using Wbtoon.Domain.Enums;
using Wbtoon.Infrastructure.Messaging;
using Wbtoon.Infrastructure.Persistence;

namespace Wbtoon.Worker.Consumers;

public sealed class ChapterTranslateConsumer(
    AppDbContext db,
    IPageTranslationService translationService,
    IStorageRouter storageRouter,
    IPipelineStateTracker stateTracker,
    ConsumerFailureGuard failureGuard,
    IDiagnosticTracer tracer) : IConsumer<ChapterTranslateCommand>
{
    public async Task Consume(ConsumeContext<ChapterTranslateCommand> context)
    {
        var msg = context.Message;
        await failureGuard.ExecuteSafelyAsync(msg.TraceId, nameof(ChapterTranslateConsumer), async () =>
        {
            await stateTracker.RecordHeartbeatAsync(
                msg.JobId, msg.UserId, JobStatus.Ingesting, 10, "Worker picked up chapter job.", context.CancellationToken);

            var chapter = await db.Chapters
                .Include(c => c.Series)
                .Include(c => c.Pages)
                .FirstOrDefaultAsync(c => c.Id == msg.ChapterId, context.CancellationToken);

            if (chapter is null || chapter.Series is null || chapter.Pages.Count == 0)
            {
                await stateTracker.MarkFailedAsync(
                    msg.JobId, msg.UserId, $"Chapter '{msg.ChapterId}' has no stored pages to translate.", context.CancellationToken);
                return;
            }

            var pageInputs = new List<UploadedPageInput>(chapter.Pages.Count);
            var openedStreams = new List<Stream>(chapter.Pages.Count);
            try
            {
                foreach (var page in chapter.Pages.OrderBy(p => p.PageIndex))
                {
                    var stream = await storageRouter.OpenReadAsync(page.RawStorageKey, chapter.Series.StorageTarget, context.CancellationToken);
                    openedStreams.Add(stream);
                    var fileName = Path.GetFileName(page.RawStorageKey);
                    pageInputs.Add(new UploadedPageInput(page.PageIndex, fileName, "image/png", stream));
                }

                await translationService.TranslatePagesAsync(
                    new TranslatePagesRequest(
                        msg.UserId,
                        chapter.Series.Title,
                        chapter.ChapterNumber,
                        msg.SourceLang,
                        msg.TargetLang,
                        msg.Profile,
                        pageInputs,
                        msg.JobId,
                        msg.TraceId),
                    context.CancellationToken);

                tracer.RecordStep(new FunctionStepRecord(
                    msg.TraceId, "Wbtoon.Worker", nameof(ChapterTranslateConsumer), nameof(Consume),
                    new { msg.JobId, msg.ChapterId }, null, new { status = "Completed" }, 0));
            }
            finally
            {
                foreach (var s in openedStreams)
                    await s.DisposeAsync();
            }
        }, context.CancellationToken);
    }
}
