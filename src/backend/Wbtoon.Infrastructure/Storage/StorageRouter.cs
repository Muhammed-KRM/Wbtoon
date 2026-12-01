using Wbtoon.Application.Interfaces;
using Wbtoon.Domain.Enums;

namespace Wbtoon.Infrastructure.Storage;

public sealed class StorageRouter(
    SafeLocalStorageProvider localProvider,
    MinioR2StorageProvider minioProvider,
    GoogleDriveStorageProvider googleDriveProvider) : IStorageRouter
{
    public const string LocalPrefix = "local://";
    public const string MinioPrefix = "s3://";
    public const string GoogleDrivePrefix = "gdrive://";

    public async Task<string> SaveAsync(
        StorageTargetType target,
        string? folderRef,
        string relativeKey,
        Stream content,
        string contentType,
        CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(content);

        switch (target)
        {
            case StorageTargetType.CloudR2Minio:
            {
                var key = await minioProvider.SaveAsync(relativeKey, content, contentType, ct);
                return $"{MinioPrefix}{key}";
            }
            case StorageTargetType.GoogleDrive:
            {
                var scopedKey = string.IsNullOrWhiteSpace(folderRef)
                    ? relativeKey
                    : $"gdrive-folder:{folderRef.Trim()}/{relativeKey.TrimStart('/')}";
                return await googleDriveProvider.SaveAsync(scopedKey, content, contentType, ct);
            }
            case StorageTargetType.LocalFolder:
            default:
            {
                var targetProvider = string.IsNullOrWhiteSpace(folderRef)
                    ? localProvider
                    : new SafeLocalStorageProvider(folderRef.Trim());
                return await targetProvider.SaveAsync(relativeKey, content, contentType, ct);
            }
        }
    }

    public async Task<Stream> OpenReadAsync(
        string storageKey,
        StorageTargetType? preferredTarget = null,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(storageKey))
            throw new UnauthorizedAccessException("Storage key must not be empty.");

        if (storageKey.StartsWith(MinioPrefix, StringComparison.OrdinalIgnoreCase))
            return await minioProvider.OpenReadAsync(storageKey[MinioPrefix.Length..], ct);

        if (storageKey.StartsWith(GoogleDrivePrefix, StringComparison.OrdinalIgnoreCase))
            return await googleDriveProvider.OpenReadAsync(storageKey, ct);

        var bareKey = storageKey.StartsWith(LocalPrefix, StringComparison.OrdinalIgnoreCase)
            ? storageKey[LocalPrefix.Length..]
            : storageKey;

        if (preferredTarget == StorageTargetType.CloudR2Minio)
            return await minioProvider.OpenReadAsync(bareKey, ct);

        if (await localProvider.ExistsAsync(bareKey, ct))
            return await localProvider.OpenReadAsync(bareKey, ct);

        return await minioProvider.OpenReadAsync(bareKey, ct);
    }

    public async Task<bool> ExistsAsync(
        string storageKey,
        StorageTargetType? preferredTarget = null,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(storageKey))
            return false;

        if (storageKey.StartsWith(MinioPrefix, StringComparison.OrdinalIgnoreCase))
            return await minioProvider.ExistsAsync(storageKey[MinioPrefix.Length..], ct);

        if (storageKey.StartsWith(GoogleDrivePrefix, StringComparison.OrdinalIgnoreCase))
            return await googleDriveProvider.ExistsAsync(storageKey, ct);

        var bareKey = storageKey.StartsWith(LocalPrefix, StringComparison.OrdinalIgnoreCase)
            ? storageKey[LocalPrefix.Length..]
            : storageKey;

        if (preferredTarget == StorageTargetType.CloudR2Minio)
            return await minioProvider.ExistsAsync(bareKey, ct);

        return await localProvider.ExistsAsync(bareKey, ct) || await minioProvider.ExistsAsync(bareKey, ct);
    }
}
