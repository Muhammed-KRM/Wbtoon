using Wbtoon.Api.Middleware;
using Wbtoon.Infrastructure;
using Wbtoon.Infrastructure.Messaging;

LoadDotEnvIfPresent();

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddControllers()
    .AddJsonOptions(options =>
    {
        options.JsonSerializerOptions.Converters.Add(
            new System.Text.Json.Serialization.JsonStringEnumConverter());
    });
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen();
builder.Services.AddSignalR();
builder.Services.AddWbtoonInfrastructure(builder.Configuration);

builder.Services.AddCors(options =>
{
    options.AddDefaultPolicy(policy =>
        policy.SetIsOriginAllowed(origin =>
            {
                if (string.IsNullOrWhiteSpace(origin)) return false;
                return origin.Equals("http://localhost:4400", StringComparison.OrdinalIgnoreCase)
                    || origin.Equals("http://127.0.0.1:4400", StringComparison.OrdinalIgnoreCase)
                    || origin.StartsWith("chrome-extension://", StringComparison.OrdinalIgnoreCase)
                    || origin.StartsWith("extension://", StringComparison.OrdinalIgnoreCase);
            })
            .AllowAnyHeader()
            .AllowAnyMethod()
            .AllowCredentials());
});

var app = builder.Build();

app.UseSwagger();
app.UseSwaggerUI();
app.UseCors();
app.UseMiddleware<GlobalExceptionMiddleware>();
app.MapControllers();
app.MapHub<PipelineHub>("/hubs/pipeline");
app.MapHub<BrowserSessionHub>(BrowserSessionHub.RoutePattern);
app.MapGet("/health", () => Results.Ok(new { status = "ok", service = "Wbtoon.Api" }));

app.Run();

static void LoadDotEnvIfPresent()
{
    var dir = new DirectoryInfo(Directory.GetCurrentDirectory());
    while (dir is not null)
    {
        var envPath = Path.Combine(dir.FullName, ".env");
        if (File.Exists(envPath))
        {
            foreach (var line in File.ReadAllLines(envPath))
            {
                if (string.IsNullOrWhiteSpace(line) || line.TrimStart().StartsWith('#'))
                    continue;
                var idx = line.IndexOf('=');
                if (idx <= 0)
                    continue;
                var key = line[..idx].Trim();
                var val = line[(idx + 1)..].Trim();
                if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable(key)))
                    Environment.SetEnvironmentVariable(key, val);
            }
            break;
        }
        dir = dir.Parent;
    }
}
