using System.Diagnostics;
using System.Net;
using System.Text.Json;
using Wbtoon.Application.Interfaces;

namespace Wbtoon.Api.Middleware;

public sealed class GlobalExceptionMiddleware(
    RequestDelegate next,
    IDiagnosticTracer tracer,
    ILogger<GlobalExceptionMiddleware> logger)
{
    public async Task InvokeAsync(HttpContext context)
    {
        var traceId = tracer.StartTrace(
            operationName: $"{context.Request.Method} {context.Request.Path}",
            clientPlatform: context.Request.Headers["X-Client-Platform"].FirstOrDefault() ?? "api",
            correlationId: context.TraceIdentifier);

        context.Items["WbtoonTraceId"] = traceId;
        context.Response.Headers["X-Trace-Id"] = traceId.ToString("N");

        var sw = Stopwatch.StartNew();
        try
        {
            await next(context);
            sw.Stop();
            tracer.CompleteTrace(traceId, context.Response.StatusCode >= 500 ? "Failed" : "Success", sw.ElapsedMilliseconds);
        }
        catch (Exception ex)
        {
            sw.Stop();
            logger.LogError(ex, "Yakalanmayan API hatasi (TraceId={TraceId})", traceId);

            tracer.RecordException(new ExceptionRecord(
                traceId,
                "Wbtoon.Api",
                nameof(GlobalExceptionMiddleware),
                nameof(InvokeAsync),
                ex,
                new
                {
                    method = context.Request.Method,
                    path = context.Request.Path.ToString(),
                    query = context.Request.QueryString.ToString()
                }));
            tracer.CompleteTrace(traceId, "Failed", sw.ElapsedMilliseconds);

            context.Response.StatusCode = (int)HttpStatusCode.InternalServerError;
            context.Response.ContentType = "application/json";
            var readableError = ex switch
            {
                TaskCanceledException or TimeoutException => "İşlem zaman aşımına uğradı. Lütfen tekrar deneyin.",
                InvalidOperationException or HttpRequestException => ex.Message,
                _ => "Islem sirasinda beklenmeyen bir hata olustu."
            };
            var payload = JsonSerializer.Serialize(new
            {
                error = readableError,
                traceId = traceId.ToString("N")
            });
            await context.Response.WriteAsync(payload);
        }
    }
}
