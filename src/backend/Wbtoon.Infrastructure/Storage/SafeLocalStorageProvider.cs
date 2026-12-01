using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Wbtoon.Application.Interfaces;

namespace Wbtoon.Infrastructure.Storage;

public sealed class SafeLocalStorageProvider : IStorageProvider
{
    private readonly string _rootFullPath;
    private readonly string _rootPrefixWithSeparator;

    [ActivatorUtilitiesConstructor]
    public SafeLocalStorageProvider(IConfiguration configuration)
        : this(ResolveRootDirectory(configuration))
    {
    }

    public SafeLocalStorageProvider(string rootDirectory)
    {
        if (string.IsNullOrWhiteSpace(rootDirectory))
            throw new ArgumentException("Storage root directory must not be empty.", nameof(rootDirectory));

        _rootFullPath = Path.GetFullPath(rootDirectory);
        _rootPrefixWithSeparator = _rootFullPath.EndsWith(Path.DirectorySeparatorChar)
            ? _rootFullPath
            : _rootFullPath + Path.DirectorySeparatorChar;

        Directory.CreateDirectory(_rootFullPath);
    }

    public async Task<string> SaveAsync(string relativeKey, Stream content, string contentType, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(content);

        var (normalizedKey, fullTargetPath) = ResolveSafePath(relativeKey);
        var directory = Path.GetDirectoryName(fullTargetPath);
        if (!string.IsNullOrEmpty(directory))
            Directory.CreateDirectory(directory);

        await using var fileStream = new FileStream(
            fullTargetPath,
            FileMode.Create,
            FileAccess.Write,
            FileShare.None,
            bufferSize: 81920,
            useAsync: true);

        await content.CopyToAsync(fileStream, ct);
        await fileStream.FlushAsync(ct);

        return normalizedKey;
    }

    public Task<Stream> OpenReadAsync(string relativeKey, CancellationToken ct = default)
    {
        ct.ThrowIfCancellationRequested();

        var (_, fullTargetPath) = ResolveSafePath(relativeKey);
        if (!File.Exists(fullTargetPath))
            throw new FileNotFoundException($"Stored object '{relativeKey}' was not found.", fullTargetPath);

        Stream stream = new FileStream(
            fullTargetPath,
            FileMode.Open,
            FileAccess.Read,
            FileShare.Read,
            bufferSize: 81920,
            useAsync: true);

        return Task.FromResult(stream);
    }

    public Task<bool> ExistsAsync(string relativeKey, CancellationToken ct = default)
    {
        ct.ThrowIfCancellationRequested();

        var (_, fullTargetPath) = ResolveSafePath(relativeKey);
        return Task.FromResult(File.Exists(fullTargetPath));
    }

    private (string NormalizedKey, string FullPath) ResolveSafePath(string relativeKey)
    {
        if (string.IsNullOrWhiteSpace(relativeKey))
            throw new UnauthorizedAccessException("Storage key must not be empty.");

        var trimmed = relativeKey.Trim();
        if (trimmed.StartsWith('/') || trimmed.StartsWith('\\') || Path.IsPathRooted(trimmed))
            throw new UnauthorizedAccessException($"Rooted or absolute storage key is forbidden: '{relativeKey}'.");

        var platformRelative = trimmed.Replace('/', Path.DirectorySeparatorChar).Replace('\\', Path.DirectorySeparatorChar);
        var combined = Path.Combine(_rootFullPath, platformRelative);
        var fullTarget = Path.GetFullPath(combined);

        if (!fullTarget.StartsWith(_rootPrefixWithSeparator, StringComparison.OrdinalIgnoreCase))
            throw new UnauthorizedAccessException($"Path traversal detected for storage key '{relativeKey}'.");

        var normalizedKey = trimmed.Replace('\\', '/');
        return (normalizedKey, fullTarget);
    }

    private static string ResolveRootDirectory(IConfiguration configuration)
    {
        var configured = configuration["STORAGE_LOCAL_ROOT"]
            ?? Environment.GetEnvironmentVariable("STORAGE_LOCAL_ROOT");

        return string.IsNullOrWhiteSpace(configured)
            ? Path.Combine(AppContext.BaseDirectory, "Storage")
            : configured.Trim();
    }
}
