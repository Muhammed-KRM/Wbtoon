using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;
using Wbtoon.Application.Interfaces;

namespace Wbtoon.Api.Controllers;

[ApiController]
[Route("api/v1/series")]
public sealed class SeriesController(IGlossaryService glossaryService) : ControllerBase
{
    [HttpGet]
    public async Task<ActionResult<IReadOnlyList<SeriesDto>>> GetSeries(CancellationToken ct = default) =>
        Ok(await glossaryService.GetSeriesListAsync(ResolveUserId(), ct));

    [HttpPost]
    public async Task<ActionResult<SeriesDto>> CreateOrUpdateSeries(
        [FromBody] CreateOrUpdateSeriesRequest request,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(request.Title))
            return BadRequest(new { error = "Series title is required." });
        return Ok(await glossaryService.CreateOrUpdateSeriesAsync(ResolveUserId(), request, ct));
    }

    [HttpPatch("{seriesId:guid}/storage")]
    public async Task<ActionResult<SeriesDto>> UpdateSeriesStorage(
        Guid seriesId,
        [FromBody] UpdateSeriesStorageRequest request,
        CancellationToken ct = default)
    {
        var updated = await glossaryService.UpdateSeriesStorageAsync(ResolveUserId(), seriesId, request, ct);
        return updated is null ? NotFound() : Ok(updated);
    }

    [HttpGet("{seriesId:guid}/glossary")]
    public async Task<ActionResult<IReadOnlyList<GlossaryTermDto>>> GetGlossary(
        Guid seriesId,
        [FromQuery] string? search = null,
        CancellationToken ct = default) =>
        Ok(await glossaryService.GetTermsAsync(seriesId, search, ct));

    [HttpPut("{seriesId:guid}/glossary")]
    public async Task<ActionResult<GlossaryTermDto>> UpsertTerm(
        Guid seriesId,
        [FromBody] UpsertGlossaryTermRequest request,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(request.SourceTerm) || string.IsNullOrWhiteSpace(request.TargetTerm))
            return BadRequest(new { error = "SourceTerm and TargetTerm are required." });

        return Ok(await glossaryService.UpsertTermAsync(seriesId, request, ct));
    }

    [HttpPost("{seriesId:guid}/glossary/import")]
    public async Task<ActionResult<object>> ImportGlossary(
        Guid seriesId,
        [FromBody] IReadOnlyList<GlossaryImportTermDto> terms,
        CancellationToken ct = default)
    {
        var imported = await glossaryService.ImportTermsAsync(seriesId, terms, ct);
        return Ok(new { imported });
    }

    [HttpDelete("{seriesId:guid}/glossary/{termId:guid}")]
    public async Task<IActionResult> DeleteTerm(Guid seriesId, Guid termId, CancellationToken ct = default)
    {
        var removed = await glossaryService.DeleteTermAsync(seriesId, termId, ct);
        return removed ? NoContent() : NotFound();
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
