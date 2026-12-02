using Microsoft.AspNetCore.SignalR;
using Wbtoon.Application.Interfaces;

namespace Wbtoon.Infrastructure.Messaging;

public sealed class BrowserSessionHub : Hub
{
    public const string RoutePattern = "/hubs/browser-session";

    public static string SessionGroupName(string sessionId) => $"browser-session:{sessionId.Trim()}";

    public Task JoinSession(string sessionId)
    {
        if (string.IsNullOrWhiteSpace(sessionId))
            throw new HubException("sessionId is required.");

        return Groups.AddToGroupAsync(Context.ConnectionId, SessionGroupName(sessionId), Context.ConnectionAborted);
    }

    public Task LeaveSession(string sessionId)
    {
        if (string.IsNullOrWhiteSpace(sessionId))
            throw new HubException("sessionId is required.");

        return Groups.RemoveFromGroupAsync(Context.ConnectionId, SessionGroupName(sessionId), Context.ConnectionAborted);
    }
}

public sealed class SignalRBrowserSessionFrameNotifier(IHubContext<BrowserSessionHub> hubContext)
    : IBrowserSessionFrameNotifier
{
    public const string FrameMethodName = "BrowserFrameUpdated";

    public Task NotifyFrameAsync(
        string sessionId,
        string base64Jpeg,
        string currentUrl,
        string title,
        bool safetyBlocked,
        string? safetyReason,
        CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(sessionId))
            return Task.CompletedTask;

        return hubContext.Clients
            .Group(BrowserSessionHub.SessionGroupName(sessionId))
            .SendAsync(
                FrameMethodName,
                new
                {
                    sessionId,
                    base64Jpeg,
                    currentUrl,
                    title,
                    safetyBlocked,
                    safetyReason,
                    timestampUtc = DateTime.UtcNow,
                },
                ct);
    }
}
