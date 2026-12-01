using MassTransit;
using Wbtoon.Application.Interfaces;
using Wbtoon.Infrastructure.Messaging;

namespace Wbtoon.Worker.Consumers;

public sealed class GlossaryExtractConsumer(
    IGlossaryService glossaryService,
    ConsumerFailureGuard failureGuard,
    IDiagnosticTracer tracer) : IConsumer<GlossaryExtractCommand>
{
    public async Task Consume(ConsumeContext<GlossaryExtractCommand> context)
    {
        var msg = context.Message;
        await failureGuard.ExecuteSafelyAsync(msg.TraceId, nameof(GlossaryExtractConsumer), async () =>
        {
            if (msg.Candidates.Count == 0)
                return;

            var imported = await glossaryService.ImportTermsAsync(
                msg.SeriesId,
                msg.Candidates.Select(c => new GlossaryImportTermDto(
                    c.SourceTerm,
                    c.TargetTerm,
                    c.Category,
                    "Otomatik çıkarılan seri terimi",
                    IsLocked: false)).ToList(),
                context.CancellationToken);

            tracer.RecordStep(new FunctionStepRecord(
                msg.TraceId, "Wbtoon.Worker", nameof(GlossaryExtractConsumer), nameof(Consume),
                new { msg.SeriesId, candidateCount = msg.Candidates.Count }, null, new { imported }, 0));
        }, context.CancellationToken);
    }
}
