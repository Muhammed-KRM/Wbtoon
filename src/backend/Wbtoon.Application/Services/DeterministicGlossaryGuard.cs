using System.Globalization;
using System.Text.RegularExpressions;
using Wbtoon.Application.Interfaces;

namespace Wbtoon.Application.Services;

public sealed class DeterministicGlossaryGuard : IGlossaryGuardService
{
    private static readonly CultureInfo TrCulture = CultureInfo.GetCultureInfo("tr-TR");

    public GlossaryAuditResult AuditAndRepair(
        IReadOnlyList<DialogueBlockInput> sourceBlocks,
        IReadOnlyList<TranslatedDialogueBlock> translatedBlocks,
        IReadOnlyDictionary<string, string> lockedTerms)
    {
        if (sourceBlocks.Count == 0 || translatedBlocks.Count == 0 || lockedTerms.Count == 0)
            return new GlossaryAuditResult(0, translatedBlocks, []);

        var sourceById = sourceBlocks.ToDictionary(b => b.Id, b => b.SourceText, StringComparer.Ordinal);
        var repaired = new List<TranslatedDialogueBlock>(translatedBlocks.Count);
        var violations = new List<GlossaryViolationDto>();

        foreach (var block in translatedBlocks)
        {
            if (!sourceById.TryGetValue(block.Id, out var srcText) || string.IsNullOrWhiteSpace(srcText))
            {
                repaired.Add(block);
                continue;
            }

            var currentText = block.TranslatedText ?? string.Empty;
            var notes = block.Notes;

            foreach (var (srcTerm, expectedTarget) in lockedTerms.OrderByDescending(kv => kv.Key.Length))
            {
                if (string.IsNullOrWhiteSpace(srcTerm) || string.IsNullOrWhiteSpace(expectedTarget))
                    continue;

                if (!ContainsSourceTerm(srcText, srcTerm))
                    continue;

                if (ContainsTargetWithTurkishInflection(currentText, expectedTarget))
                    continue;

                var fixedText = RepairTranslation(currentText, srcTerm, expectedTarget);
                violations.Add(new GlossaryViolationDto(block.Id, srcTerm, expectedTarget, currentText, fixedText));
                currentText = fixedText;
                notes = string.IsNullOrWhiteSpace(notes)
                    ? $"GlossaryGuard: '{expectedTarget}' zorlandı"
                    : $"{notes}; GlossaryGuard: '{expectedTarget}'";
            }

            repaired.Add(block with { TranslatedText = currentText, Notes = notes });
        }

        return new GlossaryAuditResult(violations.Count, repaired, violations);
    }

    public static bool ContainsSourceTerm(string text, string term)
    {
        if (string.IsNullOrWhiteSpace(text) || string.IsNullOrWhiteSpace(term))
            return false;

        if (ContainsCjkOrHangul(term))
            return text.Contains(term.Trim(), StringComparison.OrdinalIgnoreCase);

        var pattern = $@"(?<![\p{{L}}\p{{N}}]){Regex.Escape(term.Trim())}(?![\p{{L}}\p{{N}}])";
        return Regex.IsMatch(text, pattern, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    }

    public static bool ContainsTargetWithTurkishInflection(string translatedText, string expectedTarget)
    {
        if (string.IsNullOrWhiteSpace(translatedText) || string.IsNullOrWhiteSpace(expectedTarget))
            return false;

        var normText = NormalizeTurkish(translatedText);
        var normTarget = NormalizeTurkish(expectedTarget);
        if (normText.Contains(normTarget, StringComparison.Ordinal))
            return true;

        // Handle Turkish consonant softening at the end of proper nouns/terms (e.g., Tarikat -> Tarikatı / Kitap -> Kitabı).
        if (normTarget.Length >= 3)
        {
            var softened = ApplyTurkishConsonantSoftening(normTarget);
            if (softened != normTarget && normText.Contains(softened, StringComparison.Ordinal))
                return true;
        }

        return false;
    }

    private static string RepairTranslation(string currentText, string sourceTerm, string expectedTarget)
    {
        if (!ContainsCjkOrHangul(sourceTerm))
        {
            var pattern = $@"(?<![\p{{L}}\p{{N}}]){Regex.Escape(sourceTerm.Trim())}(?![\p{{L}}\p{{N}}])";
            if (Regex.IsMatch(currentText, pattern, RegexOptions.IgnoreCase))
                return Regex.Replace(currentText, pattern, expectedTarget, RegexOptions.IgnoreCase);
        }

        return string.IsNullOrWhiteSpace(currentText)
            ? expectedTarget
            : $"{currentText.Trim()} [{expectedTarget}]";
    }

    private static string NormalizeTurkish(string value) =>
        value.Trim().ToLower(TrCulture);

    private static string ApplyTurkishConsonantSoftening(string lowerWord)
    {
        var last = lowerWord[^1];
        return last switch
        {
            'p' => lowerWord[..^1] + 'b',
            'ç' => lowerWord[..^1] + 'c',
            't' => lowerWord[..^1] + 'd',
            'k' => lowerWord[..^1] + 'ğ',
            _ => lowerWord
        };
    }

    private static bool ContainsCjkOrHangul(string value)
    {
        foreach (var ch in value)
        {
            if ((ch >= '\uAC00' && ch <= '\uD7AF') ||
                (ch >= '\u3040' && ch <= '\u30FF') ||
                (ch >= '\u4E00' && ch <= '\u9FFF'))
            {
                return true;
            }
        }
        return false;
    }
}
