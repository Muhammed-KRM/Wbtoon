using System.Diagnostics;
using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Wbtoon.Application.Interfaces;
using Wbtoon.Domain.Enums;

namespace Wbtoon.Api.Controllers;

[ApiController]
[Route("api/v1/translate")]
public sealed class TranslateController : ControllerBase
{
    private readonly IPageTranslationService translationService;
    private readonly IStorageRouter storageRouter;
    private readonly IDiagnosticTracer tracer;

    [ActivatorUtilitiesConstructor]
    public TranslateController(
        IPageTranslationService translationService,
        IStorageRouter storageRouter,
        IDiagnosticTracer tracer)
    {
        this.translationService = translationService;
        this.storageRouter = storageRouter;
        this.tracer = tracer;
    }

    public TranslateController(
        IPageTranslationService translationService,
        IStorageProvider storageProvider,
        IDiagnosticTracer tracer)
        : this(translationService, new SingleProviderRouterAdapter(storageProvider), tracer)
    {
    }
    private const long MaxFileSizeBytes = 25 * 1024 * 1024;
    private const int MaxFilesPerRequest = 50;

    private static readonly HashSet<string> AllowedExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".png", ".jpg", ".jpeg", ".webp"
    };

    [HttpPost("pages")]
    [Consumes("multipart/form-data")]
    [RequestSizeLimit(100 * 1024 * 1024)]
    public async Task<ActionResult<TranslatePagesResponseDto>> TranslatePages(
        [FromForm] List<IFormFile> files,
        [FromForm] string seriesTitle = "Untitled Series",
        [FromForm] decimal chapterNumber = 1,
        [FromForm] string sourceLang = "ko",
        [FromForm] string targetLang = "tr",
        [FromForm] TranslationQualityProfile profile = TranslationQualityProfile.StudioQuality,
        [FromForm] Guid? jobId = null,
        CancellationToken ct = default)
    {
        if (files is null || files.Count == 0)
            return BadRequest(new { error = "At least one image file is required." });

        if (files.Count > MaxFilesPerRequest)
            return BadRequest(new { error = $"Maximum {MaxFilesPerRequest} pages per request." });

        var userId = ResolveUserId();
        var traceId = tracer.StartTrace("Translate.TranslatePages", "api", userId);
        var sw = Stopwatch.StartNew();
        var openedStreams = new List<Stream>(files.Count);

        try
        {
            var inputs = new List<UploadedPageInput>(files.Count);
            for (var i = 0; i < files.Count; i++)
            {
                var file = files[i];
                var validationError = ValidateFileMetadata(file);
                if (validationError is not null)
                {
                    sw.Stop();
                    tracer.CompleteTrace(traceId, "ValidationFailed", sw.ElapsedMilliseconds);
                    return BadRequest(new { error = validationError });
                }

                var stream = file.OpenReadStream();
                openedStreams.Add(stream);

                var (isValidImage, detectedContentType) = await ValidateImageMagicBytesAsync(stream, ct);
                if (!isValidImage)
                {
                    sw.Stop();
                    tracer.CompleteTrace(traceId, "ValidationFailed", sw.ElapsedMilliseconds);
                    return BadRequest(new { error = $"Invalid or unsupported image signature in '{file.FileName}'." });
                }

                inputs.Add(new UploadedPageInput(i, file.FileName, detectedContentType, stream));
            }

            var request = new TranslatePagesRequest(
                userId,
                seriesTitle,
                chapterNumber,
                sourceLang,
                targetLang,
                profile,
                inputs,
                jobId,
                traceId);

            var result = await translationService.TranslatePagesAsync(request, ct);
            sw.Stop();
            tracer.CompleteTrace(traceId, "Success", sw.ElapsedMilliseconds);
            return Ok(result);
        }
        catch (Exception ex)
        {
            sw.Stop();
            tracer.RecordException(new ExceptionRecord(
                traceId, "Wbtoon.Api", nameof(TranslateController), nameof(TranslatePages), ex,
                new { userId, seriesTitle, chapterNumber, fileCount = files.Count }));
            tracer.CompleteTrace(traceId, "Failed", sw.ElapsedMilliseconds);
            throw;
        }
        finally
        {
            foreach (var s in openedStreams)
                await s.DisposeAsync();
        }
    }

    [HttpPost("live")]
    public async Task<ActionResult<LiveScreenTranslateResponseDto>> TranslateLiveScreen(
        [FromBody] LiveScreenTranslateRequestDto request,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(request.ImageBase64))
            return BadRequest(new { error = "ImageBase64 is required." });

        var userId = ResolveUserId();
        var traceId = tracer.StartTrace("Translate.TranslateLiveScreen", "live_overlay", userId);
        var sw = Stopwatch.StartNew();
        try
        {
            var result = await translationService.TranslateLiveScreenAsync(userId, request, traceId, ct);
            sw.Stop();
            tracer.CompleteTrace(traceId, "Success", sw.ElapsedMilliseconds);
            return Ok(result);
        }
        catch (FormatException)
        {
            sw.Stop();
            tracer.CompleteTrace(traceId, "ValidationFailed", sw.ElapsedMilliseconds);
            return BadRequest(new { error = "Invalid ImageBase64 payload." });
        }
        catch (Exception ex)
        {
            sw.Stop();
            tracer.RecordException(new ExceptionRecord(
                traceId, "Wbtoon.Api", nameof(TranslateController), nameof(TranslateLiveScreen), ex,
                new { userId, request.SourceLang, request.TargetLang }));
            tracer.CompleteTrace(traceId, "Failed", sw.ElapsedMilliseconds);
            throw;
        }
    }

    [HttpGet("chapters")]
    public async Task<ActionResult<IReadOnlyList<ChapterSummaryDto>>> GetChapters(CancellationToken ct = default)
    {
        var userId = ResolveUserId();
        var chapters = await translationService.GetChaptersAsync(userId, ct);
        return Ok(chapters);
    }

    [HttpGet("chapters/{chapterId:guid}")]
    public async Task<ActionResult<ChapterDetailDto>> GetChapterDetail(Guid chapterId, CancellationToken ct = default)
    {
        var detail = await translationService.GetChapterDetailAsync(chapterId, ct);
        return detail is null ? NotFound() : Ok(detail);
    }

    [HttpGet("storage/{*key}")]
    public async Task<IActionResult> GetStorageFile(string key, CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(key))
            return BadRequest(new { error = "Storage key is required." });

        try
        {
            var decodedKey = Uri.UnescapeDataString(key);
            var stream = await storageRouter.OpenReadAsync(decodedKey, null, ct);
            var contentType = ResolveContentType(decodedKey);
            return File(stream, contentType, enableRangeProcessing: true);
        }
        catch (UnauthorizedAccessException)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new { error = "Access denied for storage key." });
        }
        catch (FileNotFoundException)
        {
            return NotFound();
        }
    }

    private static string? ValidateFileMetadata(IFormFile file)
    {
        if (file.Length <= 0)
            return $"File '{file.FileName}' is empty.";

        if (file.Length > MaxFileSizeBytes)
            return $"File '{file.FileName}' exceeds maximum allowed size of {MaxFileSizeBytes / (1024 * 1024)} MB.";

        var ext = Path.GetExtension(file.FileName);
        if (string.IsNullOrWhiteSpace(ext) || !AllowedExtensions.Contains(ext))
            return $"File '{file.FileName}' has unsupported extension. Allowed: .png, .jpg, .jpeg, .webp.";

        return null;
    }

    private static async Task<(bool IsValid, string ContentType)> ValidateImageMagicBytesAsync(Stream stream, CancellationToken ct)
    {
        var header = new byte[12];
        var read = 0;
        while (read < header.Length)
        {
            var n = await stream.ReadAsync(header.AsMemory(read, header.Length - read), ct);
            if (n == 0)
                break;
            read += n;
        }

        if (stream.CanSeek)
            stream.Position = 0;

        if (read >= 8 &&
            header[0] == 0x89 && header[1] == 0x50 && header[2] == 0x4E && header[3] == 0x47 &&
            header[4] == 0x0D && header[5] == 0x0A && header[6] == 0x1A && header[7] == 0x0A)
        {
            return (true, "image/png");
        }

        if (read >= 3 && header[0] == 0xFF && header[1] == 0xD8 && header[2] == 0xFF)
            return (true, "image/jpeg");

        if (read >= 12 &&
            header[0] == 0x52 && header[1] == 0x49 && header[2] == 0x46 && header[3] == 0x46 &&
            header[8] == 0x57 && header[9] == 0x45 && header[10] == 0x42 && header[11] == 0x50)
        {
            return (true, "image/webp");
        }

        return (false, "application/octet-stream");
    }

    private static string ResolveContentType(string key) =>
        Path.GetExtension(key).ToLowerInvariant() switch
        {
            ".png" => "image/png",
            ".jpg" or ".jpeg" => "image/jpeg",
            ".webp" => "image/webp",
            _ => "application/octet-stream"
        };

    private Guid ResolveUserId()
    {
        var claimValue = User.FindFirstValue(ClaimTypes.NameIdentifier)
            ?? User.FindFirstValue("sub")
            ?? Request.Headers["X-User-Id"].FirstOrDefault();

        return Guid.TryParse(claimValue, out var parsed)
            ? parsed
            : IAiProviderSettingsService.DefaultUserId;
    }

    private sealed class SingleProviderRouterAdapter(IStorageProvider inner) : IStorageRouter
    {
        public Task<string> SaveAsync(
            StorageTargetType target,
            string? folderRef,
            string relativeKey,
            Stream content,
            string contentType,
            CancellationToken ct = default) =>
            inner.SaveAsync(relativeKey, content, contentType, ct);

        public Task<Stream> OpenReadAsync(
            string storageKey,
            StorageTargetType? preferredTarget = null,
            CancellationToken ct = default) =>
            inner.OpenReadAsync(storageKey, ct);

        public Task<bool> ExistsAsync(
            string storageKey,
            StorageTargetType? preferredTarget = null,
            CancellationToken ct = default) =>
            inner.ExistsAsync(storageKey, ct);
    }
}
