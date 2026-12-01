using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;
using Wbtoon.Application.Interfaces;

namespace Wbtoon.Api.Controllers;

[ApiController]
[Route("api/v1/chapters")]
public sealed class ChapterEditorController(IChapterEditorExportService editorService) : ControllerBase
{
    [HttpPut("{chapterId:guid}/pages/{pageIndex:int}/layers")]
    public async Task<ActionResult<TranslatedPageResultDto>> ReRenderLayers(
        Guid chapterId,
        int pageIndex,
        [FromBody] ReRenderPageLayersRequestDto request,
        CancellationToken ct = default)
    {
        if (request?.Layers is null || request.Layers.Count == 0)
            return BadRequest(new { error = "Layers list is required." });

        try
        {
            var updated = await editorService.ReRenderPageLayersAsync(ResolveUserId(), chapterId, pageIndex, request, null, ct);
            return Ok(updated);
        }
        catch (KeyNotFoundException ex)
        {
            return NotFound(new { error = ex.Message });
        }
    }

    [HttpGet("{chapterId:guid}/export")]
    public async Task<IActionResult> ExportChapter(
        Guid chapterId,
        [FromQuery] string format = "cbz",
        CancellationToken ct = default)
    {
        try
        {
            var exported = await editorService.ExportChapterAsync(ResolveUserId(), chapterId, format, null, ct);
            return File(exported.Bytes, exported.ContentType, exported.FileName);
        }
        catch (KeyNotFoundException ex)
        {
            return NotFound(new { error = ex.Message });
        }
        catch (ArgumentException ex)
        {
            return BadRequest(new { error = ex.Message });
        }
    }

    private Guid ResolveUserId()
    {
        var claimValue = User.FindFirstValue(ClaimTypes.NameIdentifier)
            ?? User.FindFirstValue("sub")
            ?? Request.Headers["X-User-Id"].FirstOrDefault();

        return Guid.TryParse(claimValue, out var parsed)
            ? parsed
            : IAiProviderSettingsService.DefaultUserId;
    }
}
