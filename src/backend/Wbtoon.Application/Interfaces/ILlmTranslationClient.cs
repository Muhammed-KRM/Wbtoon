using Wbtoon.Domain.Enums;

namespace Wbtoon.Application.Interfaces;

public sealed record DialogueBlockInput(
    string Id,
    string SourceText,
    string SourceLang);

public sealed record TranslatedDialogueBlock(
    string Id,
    string TranslatedText,
    double? Confidence = null,
    string? Notes = null,
    string? StyleHint = null);

public sealed record GlossaryCandidateDto(
    string SourceTerm,
    string TargetTerm,
    string Category = "Character");

public sealed record LlmTranslationRequest(
    Guid UserId,
    Guid TraceId,
    PipelineStageType Stage,
    IReadOnlyList<DialogueBlockInput> Blocks,
    string TargetLang = "tr",
    IReadOnlyDictionary<string, string>? GlossaryTerms = null,
    string? SeriesContext = null);

public sealed record LlmTranslationResult(
    IReadOnlyList<TranslatedDialogueBlock> Blocks,
    string ProviderUsed,
    string ModelUsed,
    bool UsedFallbackProvider,
    bool RetriedWithoutOptionalParams,
    int TokensIn,
    int TokensOut,
    int LatencyMs,
    string? FinishReason,
    IReadOnlyList<GlossaryCandidateDto>? GlossaryCandidates = null);

public interface ILlmTranslationClient
{
    Task<LlmTranslationResult> TranslateBatchAsync(LlmTranslationRequest request, CancellationToken ct = default);
}
