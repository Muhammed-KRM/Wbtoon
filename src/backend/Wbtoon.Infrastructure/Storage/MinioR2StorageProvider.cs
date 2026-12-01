using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Minio;
using Minio.DataModel.Args;
using Minio.Exceptions;
using Wbtoon.Application.Interfaces;

namespace Wbtoon.Infrastructure.Storage;

public sealed class MinioR2StorageProvider : IStorageProvider
{
    private readonly IMinioClient _client;
    private readonly string _bucket;
    private readonly SemaphoreSlim _bucketLock = new(1, 1);
    private volatile bool _bucketVerified;

    [ActivatorUtilitiesConstructor]
    public MinioR2StorageProvider(IConfiguration config)
        : this(
            CreateClient(config),
            config["MINIO_BUCKET"] ?? Environment.GetEnvironmentVariable("MINIO_BUCKET") ?? "wbtoon-media")
    {
    }

    public MinioR2StorageProvider(IMinioClient client, string bucketName = "wbtoon-media")
    {
        _client = client;
        _bucket = string.IsNullOrWhiteSpace(bucketName) ? "wbtoon-media" : bucketName.Trim();
    }

    public async Task<string> SaveAsync(string relativeKey, Stream content, string contentType, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(content);
        var key = NormalizeKey(relativeKey);
        await EnsureBucketExistsAsync(ct);

        if (content.CanSeek)
            content.Position = 0;

        var args = new PutObjectArgs()
            .WithBucket(_bucket)
            .WithObject(key)
            .WithStreamData(content)
            .WithObjectSize(content.CanSeek ? content.Length : -1)
            .WithContentType(string.IsNullOrWhiteSpace(contentType) ? "application/octet-stream" : contentType);

        await _client.PutObjectAsync(args, ct);
        return key;
    }

    public async Task<Stream> OpenReadAsync(string relativeKey, CancellationToken ct = default)
    {
        var key = NormalizeKey(relativeKey);
        await EnsureBucketExistsAsync(ct);

        var tempFilePath = Path.Combine(Path.GetTempPath(), $"wbtoon_s3_{Guid.NewGuid():N}");
        try
        {
            var args = new GetObjectArgs()
                .WithBucket(_bucket)
                .WithObject(key)
                .WithFile(tempFilePath);

            await _client.GetObjectAsync(args, ct);
            return new FileStream(
                tempFilePath,
                FileMode.Open,
                FileAccess.Read,
                FileShare.Read,
                bufferSize: 81920,
                FileOptions.Asynchronous | FileOptions.DeleteOnClose);
        }
        catch (ObjectNotFoundException ex)
        {
            if (File.Exists(tempFilePath))
                File.Delete(tempFilePath);
            throw new FileNotFoundException($"MinIO object '{key}' was not found.", key, ex);
        }
        catch
        {
            if (File.Exists(tempFilePath))
                File.Delete(tempFilePath);
            throw;
        }
    }

    public async Task<bool> ExistsAsync(string relativeKey, CancellationToken ct = default)
    {
        var key = NormalizeKey(relativeKey);
        try
        {
            await EnsureBucketExistsAsync(ct);
            await _client.StatObjectAsync(new StatObjectArgs().WithBucket(_bucket).WithObject(key), ct);
            return true;
        }
        catch (ObjectNotFoundException)
        {
            return false;
        }
        catch (BucketNotFoundException)
        {
            return false;
        }
    }

    private async Task EnsureBucketExistsAsync(CancellationToken ct)
    {
        if (_bucketVerified)
            return;

        await _bucketLock.WaitAsync(ct);
        try
        {
            if (_bucketVerified)
                return;

            var exists = await _client.BucketExistsAsync(new BucketExistsArgs().WithBucket(_bucket), ct);
            if (!exists)
                await _client.MakeBucketAsync(new MakeBucketArgs().WithBucket(_bucket), ct);

            _bucketVerified = true;
        }
        finally
        {
            _bucketLock.Release();
        }
    }

    private static string NormalizeKey(string relativeKey)
    {
        if (string.IsNullOrWhiteSpace(relativeKey))
            throw new UnauthorizedAccessException("Storage key must not be empty.");

        var normalized = relativeKey.Trim().Replace('\\', '/').TrimStart('/');
        if (normalized.Contains("..", StringComparison.Ordinal))
            throw new UnauthorizedAccessException($"Path traversal is forbidden in object key '{relativeKey}'.");

        return normalized;
    }

    private static IMinioClient CreateClient(IConfiguration config)
    {
        var apiPort = config["MINIO_API_PORT"] ?? Environment.GetEnvironmentVariable("MINIO_API_PORT") ?? "9020";
        var endpoint = config["MINIO_ENDPOINT"]
            ?? Environment.GetEnvironmentVariable("MINIO_ENDPOINT")
            ?? $"127.0.0.1:{apiPort}";
        var accessKey = config["MINIO_ACCESS_KEY"]
            ?? Environment.GetEnvironmentVariable("MINIO_ACCESS_KEY")
            ?? config["MINIO_ROOT_USER"]
            ?? Environment.GetEnvironmentVariable("MINIO_ROOT_USER")
            ?? "wbtoon_minio";
        var secretKey = config["MINIO_SECRET_KEY"]
            ?? Environment.GetEnvironmentVariable("MINIO_SECRET_KEY")
            ?? config["MINIO_ROOT_PASSWORD"]
            ?? Environment.GetEnvironmentVariable("MINIO_ROOT_PASSWORD")
            ?? "wbtoon_local_s3_2026";
        var useSsl = string.Equals(
            config["MINIO_USE_SSL"] ?? Environment.GetEnvironmentVariable("MINIO_USE_SSL"),
            "true",
            StringComparison.OrdinalIgnoreCase)
            || endpoint.StartsWith("https://", StringComparison.OrdinalIgnoreCase);

        var cleaned = endpoint.Replace("http://", string.Empty, StringComparison.OrdinalIgnoreCase)
            .Replace("https://", string.Empty, StringComparison.OrdinalIgnoreCase)
            .TrimEnd('/');

        var parts = cleaned.Split(':', 2);
        var host = parts[0];
        var port = parts.Length == 2 && int.TryParse(parts[1], out var p) ? p : (useSsl ? 443 : 9000);

        return new MinioClient()
            .WithEndpoint(host, port)
            .WithCredentials(accessKey, secretKey)
            .WithSSL(useSsl)
            .Build();
    }
}
