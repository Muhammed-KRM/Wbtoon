namespace Wbtoon.Application.Interfaces;

public sealed record GlossaryViolationDto(
    string BlockId,
    string SourceTerm,
    string ExpectedTargetTerm,
    string OriginalTranslation,
    string RepairedTranslation);

public sealed record GlossaryAuditResult(
    int ViolationsFound,
    IReadOnlyList<TranslatedDialogueBlock> RepairedBlocks,
    IReadOnlyList<GlossaryViolationDto> ViolationDetails);

public interface IGlossaryGuardService
{
    GlossaryAuditResult AuditAndRepair(
        IReadOnlyList<DialogueBlockInput> sourceBlocks,
        IReadOnlyList<TranslatedDialogueBlock> translatedBlocks,
        IReadOnlyDictionary<string, string> lockedTerms);
}
