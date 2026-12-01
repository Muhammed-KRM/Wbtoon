using Wbtoon.Application.Interfaces;
using Wbtoon.Application.Services;
using Wbtoon.Domain.Entities;
using Wbtoon.Infrastructure.Services;

namespace Wbtoon.UnitTests;

public sealed class GlossaryGuardAndRetrievalTests
{
    [Fact]
    public void GlossaryGuard_RespectsTurkishSoftening_AndRepairsMissingLockedTerm()
    {
        var sut = new DeterministicGlossaryGuard();
        var sources = new[]
        {
            new DialogueBlockInput("b1", "Chung Myung reached Mount Hua Sect!", "en"),
            new DialogueBlockInput("b2", "Mount Hua Sect elders are here.", "en")
        };
        var translated = new[]
        {
            // "Tarikat" softened to "Tarikatı" in Turkish -> must be accepted without false violation!
            new TranslatedDialogueBlock("b1", "Chung Myung, Hua Dağı Tarikatına ulaştı!", StyleHint: "shout"),
            // Wrong translation: "Mount Hua Sect" left in English / altered -> must be repaired!
            new TranslatedDialogueBlock("b2", "Mount Hua Sect ihtiyarları burada.")
        };
        var locked = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["Chung Myung"] = "Chung Myung",
            ["Mount Hua Sect"] = "Hua Dağı Tarikat"
        };

        var audit = sut.AuditAndRepair(sources, translated, locked);

        Assert.Equal(1, audit.ViolationsFound);
        Assert.Equal("Chung Myung, Hua Dağı Tarikatına ulaştı!", audit.RepairedBlocks[0].TranslatedText);
        Assert.Contains("Hua Dağı Tarikat", audit.RepairedBlocks[1].TranslatedText);
    }

    [Fact]
    public void HybridRrf_RanksExactMatchAndVectorSimilarityHighest()
    {
        var idExact = Guid.NewGuid();
        var idVector = Guid.NewGuid();
        var idUnrelated = Guid.NewGuid();

        var terms = new List<GlossaryTerm>
        {
            new() { Id = idUnrelated, SourceTerm = "Random Pill", TargetTerm = "Rastgele Hap", Embedding = [0f, 1f] },
            new() { Id = idVector, SourceTerm = "Plum Blossom", TargetTerm = "Erik Çiçeği", Embedding = [0.99f, 0.05f] },
            new() { Id = idExact, SourceTerm = "Chung Myung", TargetTerm = "Chung Myung", IsLocked = true, Embedding = [0.6f, 0.4f] }
        };

        var ranked = GlossaryRetrievalService.RankTermsHybridRrf(
            terms,
            "Chung Myung unleashes sword qi!",
            maxTerms: 2,
            queryEmbedding: [1.0f, 0.0f]);

        Assert.Equal(2, ranked.Count);
        Assert.Equal(idExact, ranked[0].Id);
        Assert.Equal(idVector, ranked[1].Id);
    }
}
