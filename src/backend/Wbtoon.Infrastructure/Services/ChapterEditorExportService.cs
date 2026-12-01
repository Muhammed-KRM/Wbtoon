using System.Diagnostics;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Wbtoon.Application.Interfaces;
using Wbtoon.Domain.Entities;
using Wbtoon.Domain.Enums;
using Wbtoon.Infrastructure.Persistence;

namespace Wbtoon.Infrastructure.Services;

public sealed class EfChapterEditorStore(AppDbContext db) : IChapterEditorStore
{
    public Task<Chapter?> GetChapterWithPagesAsync(Guid chapterId, CancellationToken ct = default) =>
        db.Chapters
            .Include(c => c.Series)
            .Include(c => c.Pages)
            .FirstOrDefaultAsync(c => c.Id == chapterId, ct);

    public Task SaveChangesAsync(CancellationToken ct = default) =>
        db.SaveChangesAsync(ct);
}

public sealed class ChapterEditorExportService(
    IChapterEditorStore store,
    IAiWorkerClient aiWorker,
    IStorageRouter storageRouter,
    IDiagnosticTracer tracer) : IChapterEditorExportService
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public async Task<TranslatedPageResultDto> ReRenderPageLayersAsync(
        Guid userId,
        Guid chapterId,
        int pageIndex,
        ReRenderPageLayersRequestDto request,
        Guid? traceId = null,
        CancellationToken ct = default)
    {
        var ownsTrace = traceId is null || traceId == Guid.Empty;
        var activeTrace = ownsTrace ? tracer.StartTrace("ChapterEditor.ReRenderPage", "api", userId) : traceId!.Value;
        var sw = Stopwatch.StartNew();

        try
        {
            var chapter = await store.GetChapterWithPagesAsync(chapterId, ct)
                ?? throw new KeyNotFoundException($"Chapter {chapterId} not found.");

            var page = chapter.Pages.FirstOrDefault(p => p.PageIndex == pageIndex)
                ?? throw new KeyNotFoundException($"Page #{pageIndex} not found in chapter {chapterId}.");

            await using var rawStream = await storageRouter.OpenReadAsync(page.RawStorageKey, chapter.Series?.StorageTarget, ct);
            using var ms = new MemoryStream();
            await rawStream.CopyToAsync(ms, ct);
            var rawBase64 = Convert.ToBase64String(ms.ToArray());

            var blocks = request.Layers.Select((l, idx) =>
            {
                var x = l.Bbox.Length > 0 ? l.Bbox[0] : 0;
                var y = l.Bbox.Length > 1 ? l.Bbox[1] : 0;
                var w = l.Bbox.Length > 2 ? l.Bbox[2] : 80;
                var h = l.Bbox.Length > 3 ? l.Bbox[3] : 40;
                var poly = new[]
                {
                    new WorkerPoint2D(x, y),
                    new WorkerPoint2D(x + w, y),
                    new WorkerPoint2D(x + w, y + h),
                    new WorkerPoint2D(x, y + h),
                };
                var style = new WorkerTextStyleDto(
                    l.ContainerType,
                    ParseHexRgb(l.TextColorHex),
                    false,
                    null,
                    string.IsNullOrWhiteSpace(l.StrokeColorHex) ? null : ParseHexRgb(l.StrokeColorHex),
                    l.StrokeWidth,
                    l.FontWeight,
                    l.IsItalic,
                    l.RotationDeg,
                    false,
                    null,
                    false,
                    l.FontFamily,
                    true);

                return new WorkerTranslatedBlockInput(
                    l.BlockId, l.TranslatedText, l.SourceText, poly, [x, y, w, h], null,
                    l.ContainerType == "speech_bubble", [255, 255, 255], 0.0, l.FontSize, 0, idx,
                    chapter.Series?.SourceLang ?? "ko", style, l.FontFamily);
            }).ToList();

            var sliceMap = new[]
            {
                new WorkerSliceMapEntry(0, 0, 0, Math.Max(1, page.Height), 0, Math.Max(1, page.Height), 1.0, Math.Max(1, page.Width), Math.Max(1, page.Height))
            };
            var renderRes = await aiWorker.RenderAsync(
                activeTrace, [rawBase64], sliceMap, blocks, request.InpaintModel ?? "lama-manga", ct);

            var renderedPage = renderRes.Pages?.FirstOrDefault();
            var imgBase64 = renderedPage?.ImageBase64 ?? renderRes.GetRenderedPages().FirstOrDefault();
            if (!string.IsNullOrWhiteSpace(imgBase64))
            {
                var comma = imgBase64.IndexOf(',');
                var cleanB64 = comma >= 0 ? imgBase64[(comma + 1)..] : imgBase64;
                var outBytes = Convert.FromBase64String(cleanB64);
                var editedKey = $"series/{chapter.SeriesId:N}/ch-{chapter.ChapterNumber}/edited/p{pageIndex}_{DateTimeOffset.UtcNow.ToUnixTimeSeconds()}.png";
                await using var outStream = new MemoryStream(outBytes, writable: false);
                var target = chapter.Series?.StorageTarget ?? StorageTargetType.LocalFolder;
                page.TranslatedStorageKey = await storageRouter.SaveAsync(target, chapter.Series?.StorageFolderRef, editedKey, outStream, "image/png", ct);
            }

            page.TextLayersJson = renderedPage?.TextLayers is { Count: > 0 }
                ? JsonSerializer.Serialize(renderedPage.TextLayers, JsonOptions)
                : JsonSerializer.Serialize(request.Layers, JsonOptions);
            await store.SaveChangesAsync(ct);

            sw.Stop();
            tracer.RecordStep(new FunctionStepRecord(
                activeTrace, "Wbtoon.Infrastructure", nameof(ChapterEditorExportService), nameof(ReRenderPageLayersAsync),
                new { chapterId, pageIndex, layerCount = request.Layers.Count },
                new { page.TranslatedStorageKey }, new { updated = true }, (int)sw.ElapsedMilliseconds));
            if (ownsTrace) tracer.CompleteTrace(activeTrace, "Success", sw.ElapsedMilliseconds);

            return new TranslatedPageResultDto(
                page.PageIndex, page.Sha256, page.RawStorageKey, page.TranslatedStorageKey, page.TextLayersJson, page.Width, page.Height);
        }
        catch (Exception ex)
        {
            sw.Stop();
            tracer.RecordException(new ExceptionRecord(
                activeTrace, "Wbtoon.Infrastructure", nameof(ChapterEditorExportService), nameof(ReRenderPageLayersAsync), ex,
                new { chapterId, pageIndex }));
            if (ownsTrace) tracer.CompleteTrace(activeTrace, "Failed", sw.ElapsedMilliseconds);
            throw;
        }
    }

    public async Task<ExportedArchiveResult> ExportChapterAsync(
        Guid userId,
        Guid chapterId,
        string format,
        Guid? traceId = null,
        CancellationToken ct = default)
    {
        var ownsTrace = traceId is null || traceId == Guid.Empty;
        var activeTrace = ownsTrace ? tracer.StartTrace("ChapterEditor.ExportChapter", "api", userId) : traceId!.Value;
        var sw = Stopwatch.StartNew();
        var fmt = (format ?? "cbz").Trim().ToLowerInvariant();

        try
        {
            var chapter = await store.GetChapterWithPagesAsync(chapterId, ct)
                ?? throw new KeyNotFoundException($"Chapter {chapterId} not found.");

            var ordered = chapter.Pages.OrderBy(p => p.PageIndex).ToList();
            if (ordered.Count == 0)
                throw new InvalidOperationException("Chapter contains no pages to export.");

            var seriesTitle = chapter.Series?.Title ?? "Wbtoon";
            var safeName = string.Concat(seriesTitle.Select(ch => Path.GetInvalidFileNameChars().Contains(ch) ? '_' : ch));
            var storageTarget = chapter.Series?.StorageTarget;

            ExportedArchiveResult result;
            if (fmt == "cbz")
            {
                var entries = new List<(int, byte[], string)>();
                foreach (var p in ordered)
                {
                    var key = p.TranslatedStorageKey ?? p.RawStorageKey;
                    var bytes = await ReadStorageBytesAsync(key, storageTarget, ct);
                    entries.Add((p.PageIndex, bytes, Path.GetExtension(key)));
                }
                result = new ExportedArchiveResult(
                    ExportBuilders.BuildCbzBytes(seriesTitle, chapter.ChapterNumber, chapter.Series?.TargetLang ?? "tr", entries),
                    "application/vnd.comicbook+zip",
                    $"{safeName}_ch{chapter.ChapterNumber}.cbz");
            }
            else if (fmt == "pdf")
            {
                var frames = new List<RawImageFrame>();
                foreach (var p in ordered)
                {
                    var key = p.TranslatedStorageKey ?? p.RawStorageKey;
                    var bytes = await ReadStorageBytesAsync(key, storageTarget, ct);
                    frames.Add(ExportBuilders.DecodeImageToRgb24(bytes, Math.Max(1, p.Width), Math.Max(1, p.Height)));
                }
                result = new ExportedArchiveResult(
                    ExportBuilders.BuildPdfBytes(frames),
                    "application/pdf",
                    $"{safeName}_ch{chapter.ChapterNumber}.pdf");
            }
            else if (fmt == "psd")
            {
                var first = ordered[0];
                var rawBytes = await ReadStorageBytesAsync(first.RawStorageKey, storageTarget, ct);
                var trBytes = first.TranslatedStorageKey is not null
                    ? await ReadStorageBytesAsync(first.TranslatedStorageKey, storageTarget, ct)
                    : rawBytes;
                var rawFrame = ExportBuilders.DecodeImageToRgb24(rawBytes, Math.Max(1, first.Width), Math.Max(1, first.Height));
                var trFrame = ExportBuilders.DecodeImageToRgb24(trBytes, Math.Max(1, first.Width), Math.Max(1, first.Height));
                result = new ExportedArchiveResult(
                    ExportBuilders.BuildLayeredPsdBytes(rawFrame, trFrame),
                    "image/vnd.adobe.photoshop",
                    $"{safeName}_ch{chapter.ChapterNumber}_p1.psd");
            }
            else
            {
                throw new ArgumentException($"Unsupported export format '{format}'. Allowed: cbz, pdf, psd.");
            }

            sw.Stop();
            tracer.RecordStep(new FunctionStepRecord(
                activeTrace, "Wbtoon.Infrastructure", nameof(ChapterEditorExportService), nameof(ExportChapterAsync),
                new { chapterId, fmt }, new { pageCount = ordered.Count }, new { bytes = result.Bytes.Length }, (int)sw.ElapsedMilliseconds));
            if (ownsTrace) tracer.CompleteTrace(activeTrace, "Success", sw.ElapsedMilliseconds);
            return result;
        }
        catch (Exception ex)
        {
            sw.Stop();
            tracer.RecordException(new ExceptionRecord(
                activeTrace, "Wbtoon.Infrastructure", nameof(ChapterEditorExportService), nameof(ExportChapterAsync), ex,
                new { chapterId, fmt }));
            if (ownsTrace) tracer.CompleteTrace(activeTrace, "Failed", sw.ElapsedMilliseconds);
            throw;
        }
    }

    private async Task<byte[]> ReadStorageBytesAsync(string key, StorageTargetType? target, CancellationToken ct)
    {
        await using var s = await storageRouter.OpenReadAsync(key, target, ct);
        using var ms = new MemoryStream();
        await s.CopyToAsync(ms, ct);
        return ms.ToArray();
    }

    private static int[] ParseHexRgb(string hex)
    {
        var clean = hex.Trim().TrimStart('#');
        if (clean.Length == 6 &&
            byte.TryParse(clean[0..2], System.Globalization.NumberStyles.HexNumber, null, out var r) &&
            byte.TryParse(clean[2..4], System.Globalization.NumberStyles.HexNumber, null, out var g) &&
            byte.TryParse(clean[4..6], System.Globalization.NumberStyles.HexNumber, null, out var b))
        {
            return [r, g, b];
        }
        return [20, 20, 19];
    }
}
