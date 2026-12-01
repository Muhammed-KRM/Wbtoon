using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Wbtoon.Infrastructure.Diagnostics;

public static partial class SecretMasker
{
    private static readonly string[] SensitiveKeys =
    [
        "apikey", "api_key", "authorization", "bearer", "password", "pwd", "token", "secret", "cookie", "clientsecret"
    ];

    private static readonly JsonSerializerOptions SerializerOptions = new()
    {
        WriteIndented = false,
        MaxDepth = 16
    };

    [GeneratedRegex(@"sk-[A-Za-z0-9_\-]{12,}", RegexOptions.Compiled)]
    private static partial Regex SecretTokenRegex();

    [GeneratedRegex(@"Bearer\s+[A-Za-z0-9\._\-]{10,}", RegexOptions.IgnoreCase | RegexOptions.Compiled)]
    private static partial Regex BearerRegex();

    public static string MaskString(string? input)
    {
        if (string.IsNullOrEmpty(input))
            return string.Empty;

        var masked = SecretTokenRegex().Replace(input, "***REDACTED_KEY***");
        return BearerRegex().Replace(masked, "Bearer ***REDACTED***");
    }

    public static string SerializeMasked(object? value)
    {
        if (value is null)
            return "{}";

        try
        {
            var node = JsonSerializer.SerializeToNode(value, SerializerOptions);
            if (node is null)
                return "{}";

            MaskNode(node);
            return node.ToJsonString(SerializerOptions);
        }
        catch
        {
            return JsonSerializer.Serialize(new { raw = MaskString(value.ToString()) });
        }
    }

    private static void MaskNode(JsonNode node)
    {
        if (node is JsonObject obj)
        {
            foreach (var key in obj.Select(kvp => kvp.Key).ToList())
            {
                if (IsSensitiveKey(key))
                {
                    obj[key] = "***REDACTED***";
                    continue;
                }

                if (obj[key] is JsonValue val && val.TryGetValue<string>(out var s))
                {
                    obj[key] = MaskString(s);
                }
                else if (obj[key] is not null)
                {
                    MaskNode(obj[key]!);
                }
            }
        }
        else if (node is JsonArray arr)
        {
            for (var i = 0; i < arr.Count; i++)
            {
                if (arr[i] is JsonValue val && val.TryGetValue<string>(out var s))
                    arr[i] = MaskString(s);
                else if (arr[i] is not null)
                    MaskNode(arr[i]!);
            }
        }
    }

    private static bool IsSensitiveKey(string key)
    {
        var normalized = key.Replace("-", string.Empty).Replace("_", string.Empty).ToLowerInvariant();
        return SensitiveKeys.Any(s => normalized.Contains(s.Replace("_", string.Empty), StringComparison.Ordinal));
    }
}
