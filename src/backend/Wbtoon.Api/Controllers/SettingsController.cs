using System.Diagnostics;
using System.Security.Claims;
using FluentValidation;
using Microsoft.AspNetCore.Mvc;
using Wbtoon.Application.Interfaces;
using Wbtoon.Application.Validators;

namespace Wbtoon.Api.Controllers;

[ApiController]
[Route("api/v1/settings/ai")]
public sealed class SettingsController(
    IAiProviderSettingsService settingsService,
    IDiagnosticTracer tracer,
    IValidator<UpdateAiProviderSettingsRequest>? updateValidator = null,
    IValidator<ProviderTestRequestDto>? testValidator = null) : ControllerBase
{
    private readonly IValidator<UpdateAiProviderSettingsRequest> _updateValidator =
        updateValidator ?? new AiProviderSettingsValidator();

    private readonly IValidator<ProviderTestRequestDto> _testValidator =
        testValidator ?? new ProviderTestRequestValidator();

    [HttpGet]
    public async Task<ActionResult<AiProviderSettingsResponseDto>> GetAiSettings(CancellationToken ct)
    {
        var userId = ResolveUserId();
        var settings = await settingsService.GetSettingsAsync(userId, ct);
        return Ok(settings);
    }

    [HttpPut]
    public async Task<ActionResult<AiProviderSettingsResponseDto>> UpdateAiSettings(
        [FromBody] UpdateAiProviderSettingsRequest request,
        CancellationToken ct)
    {
        var validation = await _updateValidator.ValidateAsync(request, ct);
        if (!validation.IsValid)
        {
            foreach (var err in validation.Errors)
                ModelState.AddModelError(err.PropertyName, err.ErrorMessage);
            return ValidationProblem(ModelState);
        }

        var userId = ResolveUserId();
        var traceId = tracer.StartTrace("Settings.UpdateAiSettings", "api", userId);
        var sw = Stopwatch.StartNew();

        try
        {
            var updated = await settingsService.UpdateSettingsAsync(userId, request, ct);
            sw.Stop();
            tracer.RecordStep(new FunctionStepRecord(
                traceId,
                "Wbtoon.Api",
                nameof(SettingsController),
                nameof(UpdateAiSettings),
                new { userId, request.AllowFallbackToSecondaryProvider, providerCount = request.Providers.Count },
                null,
                new { stageCount = updated.Stages.Count },
                (int)sw.ElapsedMilliseconds));
            tracer.CompleteTrace(traceId, "Success", sw.ElapsedMilliseconds);
            return Ok(updated);
        }
        catch (Exception ex)
        {
            sw.Stop();
            tracer.RecordException(new ExceptionRecord(traceId, "Wbtoon.Api", nameof(SettingsController), nameof(UpdateAiSettings), ex));
            tracer.CompleteTrace(traceId, "Failed", sw.ElapsedMilliseconds);
            throw;
        }
    }

    [HttpGet("models")]
    public async Task<ActionResult<ProviderModelsResponseDto>> GetModels(
        [FromQuery] string? provider,
        CancellationToken ct)
    {
        var userId = ResolveUserId();
        var traceId = tracer.StartTrace("Settings.GetModels", "api", userId);
        var sw = Stopwatch.StartNew();

        try
        {
            var models = await settingsService.GetAvailableModelsAsync(userId, provider, traceId, ct);
            sw.Stop();
            tracer.CompleteTrace(traceId, "Success", sw.ElapsedMilliseconds);
            return Ok(models);
        }
        catch (Exception ex)
        {
            sw.Stop();
            tracer.RecordException(new ExceptionRecord(traceId, "Wbtoon.Api", nameof(SettingsController), nameof(GetModels), ex));
            tracer.CompleteTrace(traceId, "Failed", sw.ElapsedMilliseconds);
            throw;
        }
    }

    [HttpPost("test")]
    public async Task<ActionResult<ProviderTestResultDto>> TestProvider(
        [FromBody] ProviderTestRequestDto request,
        CancellationToken ct)
    {
        var validation = await _testValidator.ValidateAsync(request, ct);
        if (!validation.IsValid)
        {
            foreach (var err in validation.Errors)
                ModelState.AddModelError(err.PropertyName, err.ErrorMessage);
            return ValidationProblem(ModelState);
        }

        var userId = ResolveUserId();
        var traceId = tracer.StartTrace("Settings.TestProvider", "api", userId);
        var sw = Stopwatch.StartNew();

        try
        {
            var result = await settingsService.TestConnectionAsync(userId, request, traceId, ct);
            sw.Stop();
            tracer.CompleteTrace(traceId, result.Success ? "Success" : "Warning", sw.ElapsedMilliseconds);
            return Ok(result);
        }
        catch (Exception ex)
        {
            sw.Stop();
            tracer.RecordException(new ExceptionRecord(traceId, "Wbtoon.Api", nameof(SettingsController), nameof(TestProvider), ex));
            tracer.CompleteTrace(traceId, "Failed", sw.ElapsedMilliseconds);
            throw;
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
