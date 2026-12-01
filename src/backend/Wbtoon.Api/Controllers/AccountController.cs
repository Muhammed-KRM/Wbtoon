using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;
using Wbtoon.Application.Interfaces;

namespace Wbtoon.Api.Controllers;

[ApiController]
[Route("api/v1/account")]
public sealed class AccountController(ICreditLedgerService creditLedger) : ControllerBase
{
    [HttpGet("quota")]
    public async Task<ActionResult<UserQuotaDto>> GetQuota(CancellationToken ct = default) =>
        Ok(await creditLedger.GetQuotaAsync(ResolveUserId(), ct));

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
