using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;
using Wbtoon.Application.Interfaces;

namespace Wbtoon.Api.Controllers;

[ApiController]
[Route("api/v1/browser")]
public sealed class BrowserController(
    IBrowserProxyService browserProxy,
    IBrowserSessionService sessionService) : ControllerBase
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

    [HttpPost("session")]
    public async Task<ActionResult<BrowserSessionStateDto>> OpenSession(
        [FromBody] BrowserSessionOpenRequestDto request,
        CancellationToken ct = default)
    {
        try
        {
            return Ok(await sessionService.OpenOrNavigateAsync(ResolveUserId(), request, null, ct));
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

    [HttpGet("session/{sessionId}")]
    public async Task<ActionResult<BrowserSessionStateDto>> GetSession(string sessionId, CancellationToken ct = default)
    {
        var state = await sessionService.GetStateAsync(sessionId, ct);
        return state is null ? NotFound(new { error = "Browser session not found." }) : Ok(state);
    }

    [HttpPost("session/{sessionId}/input")]
    public async Task<ActionResult<BrowserSessionStateDto>> SendSessionInput(
        string sessionId,
        [FromBody] BrowserSessionInputDto input,
        CancellationToken ct = default)
    {
        try
        {
            return Ok(await sessionService.SendInputAsync(ResolveUserId(), sessionId, input, ct));
        }
        catch (KeyNotFoundException ex)
        {
            return NotFound(new { error = ex.Message });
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

    [HttpPost("session/{sessionId}/capture")]
    public async Task<ActionResult<BrowserSessionStateDto>> CaptureSessionStrips(
        string sessionId,
        CancellationToken ct = default)
    {
        try
        {
            return Ok(await sessionService.CaptureDomStripsAsync(ResolveUserId(), sessionId, null, ct));
        }
        catch (KeyNotFoundException ex)
        {
            return NotFound(new { error = ex.Message });
        }
        catch (Exception ex)
        {
            return BadRequest(new { error = ex.Message });
        }
    }

    [HttpPost("session/{sessionId}/translate")]
    public async Task<ActionResult<TranslatePagesResponseDto>> TranslateSessionStrips(
        string sessionId,
        [FromBody] TranslateBrowserSessionRequestDto request,
        CancellationToken ct = default)
    {
        try
        {
            return Ok(await sessionService.TranslateSessionStripsAsync(ResolveUserId(), sessionId, request, null, ct));
        }
        catch (KeyNotFoundException ex)
        {
            return NotFound(new { error = ex.Message });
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

    [HttpDelete("session/{sessionId}")]
    public async Task<IActionResult> CloseSession(string sessionId)
    {
        await sessionService.CloseSessionAsync(sessionId);
        return NoContent();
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
