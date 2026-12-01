using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;
using Wbtoon.Application.Interfaces;

namespace Wbtoon.Api.Controllers;

[ApiController]
[Route("api/v1/jobs")]
public sealed class JobsController(IPipelineStateTracker stateTracker) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<TranslationJobDto>>> GetJobs(
        [FromQuery] int limit = 50,
        CancellationToken ct = default) =>
        Ok(await stateTracker.GetJobsAsync(ResolveUserId(), limit, ct));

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
