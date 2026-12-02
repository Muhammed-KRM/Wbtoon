using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;
using Wbtoon.Application.Interfaces;

namespace Wbtoon.Api.Controllers;

[ApiController]
[Route("api/v1/browser")]
public sealed class BrowserController(IBrowserProxyService browserProxy) : ControllerBase
{
    [HttpGet("inspect")]
    public async Task<ActionResult<BrowserInspectResponseDto>> Inspect(
        [FromQuery] string url = "https://www.google.com",
        CancellationToken ct = default)
    {
        try
        {
            return Ok(await browserProxy.InspectPageAsync(ResolveUserId(), url, null, ct));
        }
        catch (UnauthorizedAccessException ex)
        {
            return BadRequest(new { error = ex.Message });
        }
    }

    [HttpGet("image")]
    public async Task<IActionResult> ProxyImage(
        [FromQuery] string url,
        [FromQuery] string? referer = null,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(url))
            return BadRequest(new { error = "Image URL is required." });

        try
        {
            var (bytes, contentType) = await browserProxy.FetchRemoteImageAsync(url, referer, ct);
            return File(bytes, contentType);
        }
        catch (UnauthorizedAccessException ex)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new { error = ex.Message });
        }
        catch (Exception ex)
        {
            return BadRequest(new { error = ex.Message });
        }
    }

    [HttpPost("translate")]
    public async Task<ActionResult<TranslatePagesResponseDto>> TranslateRemoteImages(
        [FromBody] TranslateRemoteImagesRequestDto request,
        CancellationToken ct = default)
    {
        if (request?.ImageUrls is null || request.ImageUrls.Count == 0)
            return BadRequest(new { error = "At least one image URL is required." });

        try
        {
            return Ok(await browserProxy.TranslateRemoteImagesAsync(ResolveUserId(), request, null, ct));
        }
        catch (UnauthorizedAccessException ex)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new { error = ex.Message });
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
