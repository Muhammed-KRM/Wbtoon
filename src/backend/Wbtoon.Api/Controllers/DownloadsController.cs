using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;
using Wbtoon.Application.Interfaces;

namespace Wbtoon.Api.Controllers;

[ApiController]
[Route("api/v1/downloads")]
public sealed class DownloadsController(IBatchDownloadOrchestrator orchestrator) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<DownloadQueueItemDto>>> GetQueue(
        [FromQuery] int limit = 100,
        CancellationToken ct = default) =>
        Ok(await orchestrator.GetQueueAsync(ResolveUserId(), limit, ct));

    [HttpPost("enqueue")]
    public async Task<ActionResult<IReadOnlyList<DownloadQueueItemDto>>> Enqueue(
        [FromBody] EnqueueDownloadsRequest request,
        CancellationToken ct = default)
    {
        if (request.Chapters is null || request.Chapters.Count == 0)
            return BadRequest(new { error = "At least one chapter item is required." });

        return Ok(await orchestrator.EnqueueAsync(ResolveUserId(), request, ct));
    }

    [HttpPost("{itemId:guid}/pause")]
    public async Task<ActionResult<DownloadQueueItemDto>> Pause(Guid itemId, CancellationToken ct = default)
    {
        var item = await orchestrator.PauseAsync(ResolveUserId(), itemId, ct);
        return item is null ? NotFound() : Ok(item);
    }

    [HttpPost("{itemId:guid}/resume")]
    public async Task<ActionResult<DownloadQueueItemDto>> Resume(Guid itemId, CancellationToken ct = default)
    {
        var item = await orchestrator.ResumeAsync(ResolveUserId(), itemId, ct);
        return item is null ? NotFound() : Ok(item);
    }

    [HttpPost("{itemId:guid}/retry")]
    public async Task<ActionResult<DownloadQueueItemDto>> Retry(Guid itemId, CancellationToken ct = default)
    {
        var item = await orchestrator.RetryAsync(ResolveUserId(), itemId, ct);
        return item is null ? NotFound() : Ok(item);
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
