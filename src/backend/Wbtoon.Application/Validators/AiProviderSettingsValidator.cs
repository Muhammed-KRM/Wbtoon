using FluentValidation;
using Wbtoon.Application.Interfaces;

namespace Wbtoon.Application.Validators;

public sealed class AiProviderSettingsValidator : AbstractValidator<UpdateAiProviderSettingsRequest>
{
    public AiProviderSettingsValidator()
    {
        RuleFor(x => x.Providers)
            .NotNull()
            .WithMessage("Providers configuration is required.");

        RuleForEach(x => x.Providers).ChildRules(pair =>
        {
            pair.RuleFor(kvp => kvp.Key)
                .Must(AiProviderNames.IsKnown)
                .WithMessage(kvp => $"Unsupported AI provider '{kvp.Key}'.");

            pair.RuleFor(kvp => kvp.Value)
                .NotNull()
                .WithMessage("Provider configuration cannot be null.");

            pair.When(kvp => kvp.Value is not null, () =>
            {
                pair.RuleFor(kvp => kvp.Value.Provider)
                    .Must(AiProviderNames.IsKnown)
                    .WithMessage(kvp => $"Unsupported provider name '{kvp.Value.Provider}'.");

                pair.RuleFor(kvp => kvp.Value.BaseUrl)
                    .NotEmpty()
                    .When(kvp => kvp.Value.IsEnabled)
                    .WithMessage(kvp => $"BaseUrl is required when provider '{kvp.Key}' is enabled.");

                pair.RuleFor(kvp => kvp.Value.BaseUrl)
                    .Must(IsValidHttpUrl!)
                    .When(kvp => !string.IsNullOrEmpty(kvp.Value.BaseUrl))
                    .WithMessage(kvp => $"BaseUrl for provider '{kvp.Key}' must be a valid http/https URL without whitespace or control characters.");
            });
        });

        RuleFor(x => x.Stages)
            .NotNull()
            .WithMessage("Stage mappings are required.");

        RuleForEach(x => x.Stages).ChildRules(pair =>
        {
            pair.RuleFor(kvp => kvp.Value)
                .NotNull()
                .WithMessage("Stage assignment cannot be null.");

            pair.When(kvp => kvp.Value is not null, () =>
            {
                pair.RuleFor(kvp => kvp.Value.Provider)
                    .Must(AiProviderNames.IsKnown)
                    .WithMessage(kvp => $"Stage '{kvp.Key}' references unsupported provider '{kvp.Value.Provider}'.");

                pair.RuleFor(kvp => kvp.Value.ModelId)
                    .NotEmpty()
                    .Must(m => !HasControlOrNewline(m))
                    .WithMessage(kvp => $"Stage '{kvp.Key}' must specify a valid ModelId.");

                pair.RuleFor(kvp => kvp.Value.SecondaryProvider)
                    .Must(AiProviderNames.IsKnown)
                    .When(kvp => !string.IsNullOrWhiteSpace(kvp.Value.SecondaryProvider))
                    .WithMessage(kvp => $"Stage '{kvp.Key}' references unsupported secondary provider '{kvp.Value.SecondaryProvider}'.");

                pair.RuleFor(kvp => kvp.Value.Temperature)
                    .InclusiveBetween(0.0, 2.0)
                    .When(kvp => kvp.Value.Temperature.HasValue)
                    .WithMessage("Temperature must be between 0.0 and 2.0.");

                pair.RuleFor(kvp => kvp.Value.MaxTokens)
                    .GreaterThan(0)
                    .When(kvp => kvp.Value.MaxTokens.HasValue)
                    .WithMessage("MaxTokens must be greater than 0.");
            });
        });
    }

    public static bool IsValidHttpUrl(string? url)
    {
        if (string.IsNullOrWhiteSpace(url))
            return false;

        if (url.Any(static c => char.IsWhiteSpace(c) || char.IsControl(c)))
            return false;

        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri))
            return false;

        if (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps)
            return false;

        return !string.IsNullOrWhiteSpace(uri.Host);
    }

    private static bool HasControlOrNewline(string? value) =>
        !string.IsNullOrEmpty(value) && value.Any(char.IsControl);
}

public sealed class ProviderTestRequestValidator : AbstractValidator<ProviderTestRequestDto>
{
    public ProviderTestRequestValidator()
    {
        RuleFor(x => x.Provider)
            .Must(AiProviderNames.IsKnown)
            .WithMessage(x => $"Unsupported AI provider '{x.Provider}'.");

        RuleFor(x => x.BaseUrl)
            .Must(AiProviderSettingsValidator.IsValidHttpUrl!)
            .When(x => !string.IsNullOrEmpty(x.BaseUrl))
            .WithMessage("BaseUrl must be a valid http/https URL without whitespace or control characters.");
    }
}
