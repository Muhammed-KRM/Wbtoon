using Wbtoon.Infrastructure.Diagnostics;

namespace Wbtoon.UnitTests;

public sealed class SecretMaskerTests
{
    [Fact]
    public void MaskString_RedactsApiKeysAndBearerTokens()
    {
        const string raw = "Authorization: Bearer abcdef1234567890 key=sk-testSecretKeyValue123456";
        var masked = SecretMasker.MaskString(raw);

        Assert.DoesNotContain("abcdef1234567890", masked);
        Assert.DoesNotContain("sk-testSecretKeyValue123456", masked);
        Assert.Contains("***REDACTED***", masked);
        Assert.Contains("***REDACTED_KEY***", masked);
    }

    [Fact]
    public void SerializeMasked_RedactsSensitiveJsonPropertiesRecursively()
    {
        var payload = new
        {
            model = "gemini-3.8-flash-tiered",
            apiKey = "sk-my-secret-value-999999",
            nested = new { password = "super-password", safeValue = 42 }
        };

        var json = SecretMasker.SerializeMasked(payload);

        Assert.DoesNotContain("sk-my-secret-value-999999", json);
        Assert.DoesNotContain("super-password", json);
        Assert.Contains("gemini-3.8-flash-tiered", json);
        Assert.Contains("42", json);
    }
}
