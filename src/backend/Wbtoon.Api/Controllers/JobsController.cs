using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;
using Wbtoon.Application.Interfaces;

namespace Wbtoon.Api.Controllers;

[ApiController]
[Route("api/v1/jobs")]
public sealed class JobsController(
    IPipelineStateTracker stateTracker,
    IBatchLlmService? batchLlmService = null) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<TranslationJobDto>>> GetJobs(
        [FromQuery] int limit = 50,
        CancellationToken ct = default) =>
        Ok(await stateTracker.GetJobsAsync(ResolveUserId(), limit, ct));

    [HttpPost("batch")]
    public async Task<ActionResult<BatchLlmSubmitResultDto>> SubmitBatch(
        [FromBody] SubmitBatchLlmRequestDto request,
        CancellationToken ct = default)
    {
        if (batchLlmService is null)
            return StatusCode(StatusCodes.Status501NotImplemented, new { error = "Batch LLM service not registered." });
        if (request?.Chapters is null || request.Chapters.Count == 0)
            return BadRequest(new { error = "At least one chapter is required." });

        return Ok(await batchLlmService.SubmitBatchAsync(ResolveUserId(), request, null, ct));
    }

    [HttpPost("recover-zombies")]
    public async Task<ActionResult<object>> RecoverZombies(
        [FromQuery] int staleSeconds = 60,
        CancellationToken ct = default)
    {
        var threshold = TimeSpan.FromSeconds(Math.Clamp(staleSeconds, 10, 3600));
        var recovered = await stateTracker.RecoverZombieJobsAsync(threshold, ct);
        return Ok(new { recovered });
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
