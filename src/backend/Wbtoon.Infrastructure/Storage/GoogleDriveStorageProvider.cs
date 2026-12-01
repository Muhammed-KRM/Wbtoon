using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Wbtoon.Application.Interfaces;

namespace Wbtoon.Infrastructure.Storage;

public sealed class GoogleDriveStorageProvider(
    IHttpClientFactory httpClientFactory,
    IConfiguration configuration) : IStorageProvider
{
    public const string UploadEndpoint = "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name";
    public const string FilesEndpoint = "https://www.googleapis.com/drive/v3/files";

    public async Task<string> SaveAsync(string relativeKey, Stream content, string contentType, CancellationToken ct = default)
    {
        ArgumentNullException.ThrowIfNull(content);
        if (string.IsNullOrWhiteSpace(relativeKey))
            throw new ArgumentException("Key is required.", nameof(relativeKey));

        var token = ResolveAccessToken();
        if (string.IsNullOrWhiteSpace(token))
            throw new InvalidOperationException("Google Drive OAuth2 access token is not configured.");

        var fileName = Path.GetFileName(relativeKey.Replace('\\', '/'));
        var parentFolderId = ResolveFolderId(relativeKey);
        var metadata = parentFolderId is null
            ? JsonSerializer.Serialize(new { name = fileName })
            : JsonSerializer.Serialize(new { name = fileName, parents = new[] { parentFolderId } });

        using var multipart = new MultipartContent("related");
        multipart.Add(new StringContent(metadata, Encoding.UTF8, "application/json"));

        var streamContent = new StreamContent(content);
        streamContent.Headers.ContentType = new MediaTypeHeaderValue(
            string.IsNullOrWhiteSpace(contentType) ? "application/octet-stream" : contentType);
        multipart.Add(streamContent);

        var client = httpClientFactory.CreateClient("GoogleDrive");
        using var req = new HttpRequestMessage(HttpMethod.Post, UploadEndpoint) { Content = multipart };
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);

        using var resp = await client.SendAsync(req, ct);
        var body = await resp.Content.ReadAsStringAsync(ct);
        if (!resp.IsSuccessStatusCode)
            throw new HttpRequestException($"Google Drive upload failed ({(int)resp.StatusCode}): {body}", null, resp.StatusCode);

        using var doc = JsonDocument.Parse(body);
        var fileId = doc.RootElement.TryGetProperty("id", out var idEl) ? idEl.GetString() : null;
        if (string.IsNullOrWhiteSpace(fileId))
            throw new InvalidOperationException("Google Drive upload succeeded without returning a file id.");

        return $"gdrive://{fileId}/{fileName}";
    }

    public async Task<Stream> OpenReadAsync(string relativeKey, CancellationToken ct = default)
    {
        var token = ResolveAccessToken();
        if (string.IsNullOrWhiteSpace(token))
            throw new InvalidOperationException("Google Drive OAuth2 access token is not configured.");

        var fileId = ExtractFileId(relativeKey);
        var client = httpClientFactory.CreateClient("GoogleDrive");
        using var req = new HttpRequestMessage(HttpMethod.Get, $"{FilesEndpoint}/{Uri.EscapeDataString(fileId)}?alt=media");
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);

        var resp = await client.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
        if (resp.StatusCode == HttpStatusCode.NotFound)
        {
            resp.Dispose();
            throw new FileNotFoundException($"Google Drive file '{fileId}' was not found.");
        }
        if (!resp.IsSuccessStatusCode)
        {
            var err = await resp.Content.ReadAsStringAsync(ct);
            resp.Dispose();
            throw new HttpRequestException($"Google Drive read failed ({(int)resp.StatusCode}): {err}", null, resp.StatusCode);
        }

        var responseStream = await resp.Content.ReadAsStreamAsync(ct);
        return new ResponseOwningStream(resp, responseStream);
    }

    public async Task<bool> ExistsAsync(string relativeKey, CancellationToken ct = default)
    {
        var token = ResolveAccessToken();
        if (string.IsNullOrWhiteSpace(token))
            return false;

        var fileId = ExtractFileId(relativeKey);
        var client = httpClientFactory.CreateClient("GoogleDrive");
        using var req = new HttpRequestMessage(HttpMethod.Get, $"{FilesEndpoint}/{Uri.EscapeDataString(fileId)}?fields=id");
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        using var resp = await client.SendAsync(req, ct);
        return resp.IsSuccessStatusCode;
    }

    private string? ResolveAccessToken() =>
        configuration["GOOGLE_DRIVE_ACCESS_TOKEN"] ?? Environment.GetEnvironmentVariable("GOOGLE_DRIVE_ACCESS_TOKEN");

    private string? ResolveFolderId(string relativeKey)
    {
        if (relativeKey.StartsWith("gdrive-folder:", StringComparison.OrdinalIgnoreCase))
        {
            var rest = relativeKey["gdrive-folder:".Length..];
            var slash = rest.IndexOf('/');
            return slash > 0 ? rest[..slash] : rest;
        }
        return configuration["GOOGLE_DRIVE_FOLDER_ID"] ?? Environment.GetEnvironmentVariable("GOOGLE_DRIVE_FOLDER_ID");
    }

    private static string ExtractFileId(string key)
    {
        var trimmed = key.Trim();
        if (trimmed.StartsWith("gdrive://", StringComparison.OrdinalIgnoreCase))
        {
            var rest = trimmed["gdrive://".Length..];
            var slash = rest.IndexOf('/');
            return slash > 0 ? rest[..slash] : rest;
        }
        return trimmed;
    }

    private sealed class ResponseOwningStream(HttpResponseMessage response, Stream inner) : Stream
    {
        public override bool CanRead => inner.CanRead;
        public override bool CanSeek => inner.CanSeek;
        public override bool CanWrite => false;
        public override long Length => inner.Length;
        public override long Position { get => inner.Position; set => inner.Position = value; }
        public override void Flush() => inner.Flush();
        public override int Read(byte[] buffer, int offset, int count) => inner.Read(buffer, offset, count);
        public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken ct = default) => inner.ReadAsync(buffer, ct);
        public override long Seek(long offset, SeekOrigin origin) => inner.Seek(offset, origin);
        public override void SetLength(long value) => throw new NotSupportedException();
        public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                inner.Dispose();
                response.Dispose();
            }
            base.Dispose(disposing);
        }

        public override async ValueTask DisposeAsync()
        {
            await inner.DisposeAsync();
            response.Dispose();
            await base.DisposeAsync();
        }
    }
}
