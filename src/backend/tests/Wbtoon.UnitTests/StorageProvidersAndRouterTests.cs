using System.Net;
using System.Text;
using Microsoft.Extensions.Configuration;
using Wbtoon.Domain.Enums;
using Wbtoon.Infrastructure.Storage;

namespace Wbtoon.UnitTests;

public sealed class StorageProvidersAndRouterTests
{
    [Fact]
    public async Task GoogleDriveProvider_UploadsMultipartAndReadsBackStream()
    {
        var handler = new FakeDriveHttpHandler();
        var factory = new SingleClientFactory(new HttpClient(handler));
        var config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["GOOGLE_DRIVE_ACCESS_TOKEN"] = "ya29.test-token"
            })
            .Build();

        var drive = new GoogleDriveStorageProvider(factory, config);
        await using var input = new MemoryStream(Encoding.UTF8.GetBytes("png-stream-content"));

        var key = await drive.SaveAsync("gdrive-folder:folder99/ch-1/page_0.png", input, "image/png");
        Assert.Equal("gdrive://file_42/page_0.png", key);
        Assert.Contains("folder99", handler.LastUploadBody);

        await using var readStream = await drive.OpenReadAsync(key);
        using var reader = new StreamReader(readStream);
        Assert.Equal("mock-drive-bytes", await reader.ReadToEndAsync());
    }

    [Fact]
    public async Task StorageRouter_RoutesToLocalFolderAndResolvesPrefixCleanly()
    {
        var tempRoot = Path.Combine(Path.GetTempPath(), $"wbtoon_router_{Guid.NewGuid():N}");
        try
        {
            var local = new SafeLocalStorageProvider(tempRoot);
            var minio = new MinioR2StorageProvider(new ConfigurationBuilder().Build());
            var drive = new GoogleDriveStorageProvider(
                new SingleClientFactory(new HttpClient(new FakeDriveHttpHandler())),
                new ConfigurationBuilder().Build());

            var router = new StorageRouter(local, minio, drive);
            await using var ms = new MemoryStream("hello-wbtoon"u8.ToArray());
            var savedKey = await router.SaveAsync(StorageTargetType.LocalFolder, null, "series/1/page.txt", ms, "text/plain");

            Assert.Equal("series/1/page.txt", savedKey);
            Assert.True(await router.ExistsAsync(savedKey));
            await using var readBack = await router.OpenReadAsync(savedKey);
            using var sr = new StreamReader(readBack);
            Assert.Equal("hello-wbtoon", await sr.ReadToEndAsync());
        }
        finally
        {
            if (Directory.Exists(tempRoot))
                Directory.Delete(tempRoot, recursive: true);
        }
    }

    private sealed class SingleClientFactory(HttpClient client) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => client;
    }

    private sealed class FakeDriveHttpHandler : HttpMessageHandler
    {
        public string LastUploadBody { get; private set; } = string.Empty;

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            if (request.Method == HttpMethod.Post)
            {
                LastUploadBody = await request.Content!.ReadAsStringAsync(cancellationToken);
                return new HttpResponseMessage(HttpStatusCode.OK)
                {
                    Content = new StringContent("{\"id\":\"file_42\",\"name\":\"page_0.png\"}", Encoding.UTF8, "application/json")
                };
            }

            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("mock-drive-bytes", Encoding.UTF8, "application/octet-stream")
            };
        }
    }
}
