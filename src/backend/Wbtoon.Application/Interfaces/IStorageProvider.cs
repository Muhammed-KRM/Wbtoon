namespace Wbtoon.Application.Interfaces;

public interface IStorageProvider
{
    Task<string> SaveAsync(string relativeKey, Stream content, string contentType, CancellationToken ct = default);
    Task<Stream> OpenReadAsync(string relativeKey, CancellationToken ct = default);
    Task<bool> ExistsAsync(string relativeKey, CancellationToken ct = default);
}
