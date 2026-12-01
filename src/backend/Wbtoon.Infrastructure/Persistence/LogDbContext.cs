using Microsoft.EntityFrameworkCore;
using Wbtoon.Domain.Entities;

namespace Wbtoon.Infrastructure.Persistence;

public sealed class LogDbContext(DbContextOptions<LogDbContext> options) : DbContext(options)
{
    public DbSet<ExecutionTrace> ExecutionTraces => Set<ExecutionTrace>();
    public DbSet<FunctionStepLog> FunctionStepLogs => Set<FunctionStepLog>();
    public DbSet<PipelineStageTelemetry> PipelineStageTelemetries => Set<PipelineStageTelemetry>();
    public DbSet<ExternalApiCallLog> ExternalApiCallLogs => Set<ExternalApiCallLog>();
    public DbSet<SystemExceptionLog> SystemExceptionLogs => Set<SystemExceptionLog>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<ExecutionTrace>(e =>
        {
            e.HasKey(x => x.TraceId);
            e.Property(x => x.TraceId).ValueGeneratedNever();
            e.Property(x => x.OperationName).HasMaxLength(200);
            e.HasIndex(x => x.StartedAt);
        });

        modelBuilder.Entity<FunctionStepLog>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.InputArgsMaskedJson).HasColumnType("jsonb");
            e.Property(x => x.LocalVarsSnapshotJson).HasColumnType("jsonb");
            e.Property(x => x.ReturnSummaryJson).HasColumnType("jsonb");
            e.HasIndex(x => x.TraceId);
        });

        modelBuilder.Entity<PipelineStageTelemetry>(e =>
        {
            e.HasKey(x => x.Id);
            e.HasIndex(x => x.TraceId);
            e.HasIndex(x => x.JobId);
        });

        modelBuilder.Entity<ExternalApiCallLog>(e =>
        {
            e.HasKey(x => x.Id);
            e.HasIndex(x => x.TraceId);
        });

        modelBuilder.Entity<SystemExceptionLog>(e =>
        {
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).ValueGeneratedNever();
            e.Property(x => x.InnerExceptionJson).HasColumnType("jsonb");
            e.Property(x => x.VariablesAtCrashJson).HasColumnType("jsonb");
            e.Property(x => x.EnvironmentInfoJson).HasColumnType("jsonb");
            e.HasIndex(x => new { x.IsResolved, x.CreatedAt });
        });
    }
}
