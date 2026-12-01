using Wbtoon.Domain.Enums;

namespace Wbtoon.Application.Interfaces;

public interface IStorageRouter
{
    Task<string> SaveAsync(
        StorageTargetType target,
        string? folderRef,
        string relativeKey,
        Stream content,
        string contentType,
        CancellationToken ct = default);

    Task<Stream> OpenReadAsync(
        string storageKey,
        StorageTargetType? preferredTarget = null,
        CancellationToken ct = default);

    Task<bool> ExistsAsync(
        string storageKey,
        StorageTargetType? preferredTarget = null,
        CancellationToken ct = default);
}
