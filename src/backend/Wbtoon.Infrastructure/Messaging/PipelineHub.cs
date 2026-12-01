using Microsoft.AspNetCore.SignalR;
using Wbtoon.Application.Interfaces;

namespace Wbtoon.Infrastructure.Messaging;

public sealed class PipelineHub : Hub
{
    public const string RoutePattern = "/hubs/pipeline";

    public static string JobGroupName(string jobId) => $"job:{jobId.Trim()}";
    public static string UserGroupName(string userId) => $"user:{userId.Trim()}";

    public override async Task OnConnectedAsync()
    {
        if (!string.IsNullOrWhiteSpace(Context.UserIdentifier))
            await Groups.AddToGroupAsync(Context.ConnectionId, UserGroupName(Context.UserIdentifier), Context.ConnectionAborted);

        await base.OnConnectedAsync();
    }

    public Task JoinJobGroup(string jobId)
    {
        if (string.IsNullOrWhiteSpace(jobId))
            throw new HubException("jobId is required.");

        return Groups.AddToGroupAsync(Context.ConnectionId, JobGroupName(jobId), Context.ConnectionAborted);
    }

    public Task LeaveJobGroup(string jobId)
    {
        if (string.IsNullOrWhiteSpace(jobId))
            throw new HubException("jobId is required.");

        return Groups.RemoveFromGroupAsync(Context.ConnectionId, JobGroupName(jobId), Context.ConnectionAborted);
    }

    public Task JoinUserGroup(string userId)
    {
        if (string.IsNullOrWhiteSpace(userId))
            throw new HubException("userId is required.");

        return Groups.AddToGroupAsync(Context.ConnectionId, UserGroupName(userId), Context.ConnectionAborted);
    }
}

public sealed class SignalRPipelineProgressNotifier(IHubContext<PipelineHub> hubContext) : IPipelineProgressNotifier
{
    public const string ProgressMethodName = "JobProgressUpdated";

    public async Task NotifyJobProgressAsync(
        Guid jobId,
        Guid? userId,
        string stage,
        int percent,
        string message,
        CancellationToken ct = default)
    {
        var jobIdStr = jobId.ToString("D");

        await hubContext.Clients
            .Group(PipelineHub.JobGroupName(jobIdStr))
            .SendAsync(ProgressMethodName, jobIdStr, stage, percent, message, ct);

        if (userId.HasValue && userId.Value != Guid.Empty)
        {
            await hubContext.Clients
                .Group(PipelineHub.UserGroupName(userId.Value.ToString("D")))
                .SendAsync(ProgressMethodName, jobIdStr, stage, percent, message, ct);
        }
    }
}

public sealed class NullPipelineProgressNotifier : IPipelineProgressNotifier
{
    public static readonly NullPipelineProgressNotifier Instance = new();

    public Task NotifyJobProgressAsync(
        Guid jobId,
        Guid? userId,
        string stage,
        int percent,
        string message,
        CancellationToken ct = default) => Task.CompletedTask;
}
