using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace Wbtoon.Infrastructure.Persistence.Migrations.Log
{
    /// <inheritdoc />
    public partial class InitialLogSchema : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "ExecutionTraces",
                columns: table => new
                {
                    TraceId = table.Column<Guid>(type: "uuid", nullable: false),
                    CorrelationId = table.Column<string>(type: "text", nullable: false),
                    UserId = table.Column<Guid>(type: "uuid", nullable: true),
                    ClientPlatform = table.Column<string>(type: "text", nullable: false),
                    OperationName = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                    FinalStatus = table.Column<string>(type: "text", nullable: false),
                    TotalDurationMs = table.Column<long>(type: "bigint", nullable: false),
                    StartedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                    EndedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ExecutionTraces", x => x.TraceId);
                });

            migrationBuilder.CreateTable(
                name: "ExternalApiCallLogs",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    TraceId = table.Column<Guid>(type: "uuid", nullable: false),
                    ProviderName = table.Column<string>(type: "text", nullable: false),
                    EndpointUrl = table.Column<string>(type: "text", nullable: false),
                    ModelId = table.Column<string>(type: "text", nullable: false),
                    HttpStatusCode = table.Column<int>(type: "integer", nullable: false),
                    LatencyMs = table.Column<int>(type: "integer", nullable: false),
                    RetryAttempt = table.Column<int>(type: "integer", nullable: false),
                    ErrorSnippet = table.Column<string>(type: "text", nullable: true),
                    LoggedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ExternalApiCallLogs", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "FunctionStepLogs",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    TraceId = table.Column<Guid>(type: "uuid", nullable: false),
                    SequenceNo = table.Column<int>(type: "integer", nullable: false),
                    ServiceName = table.Column<string>(type: "text", nullable: false),
                    ClassName = table.Column<string>(type: "text", nullable: false),
                    MethodName = table.Column<string>(type: "text", nullable: false),
                    InputArgsMaskedJson = table.Column<string>(type: "jsonb", nullable: false),
                    LocalVarsSnapshotJson = table.Column<string>(type: "jsonb", nullable: false),
                    ReturnSummaryJson = table.Column<string>(type: "jsonb", nullable: false),
                    DurationMs = table.Column<int>(type: "integer", nullable: false),
                    VramUsedMb = table.Column<int>(type: "integer", nullable: false),
                    Status = table.Column<string>(type: "text", nullable: false),
                    LoggedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_FunctionStepLogs", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "PipelineStageTelemetries",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    TraceId = table.Column<Guid>(type: "uuid", nullable: false),
                    JobId = table.Column<Guid>(type: "uuid", nullable: true),
                    PageIndex = table.Column<int>(type: "integer", nullable: false),
                    StageName = table.Column<string>(type: "text", nullable: false),
                    ModelUsed = table.Column<string>(type: "text", nullable: false),
                    BubbleCount = table.Column<int>(type: "integer", nullable: false),
                    CacheHit = table.Column<bool>(type: "boolean", nullable: false),
                    TokensIn = table.Column<int>(type: "integer", nullable: false),
                    TokensOut = table.Column<int>(type: "integer", nullable: false),
                    LatencyMs = table.Column<int>(type: "integer", nullable: false),
                    LoggedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PipelineStageTelemetries", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "SystemExceptionLogs",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    TraceId = table.Column<Guid>(type: "uuid", nullable: false),
                    ServiceName = table.Column<string>(type: "text", nullable: false),
                    ClassName = table.Column<string>(type: "text", nullable: false),
                    MethodName = table.Column<string>(type: "text", nullable: false),
                    ExceptionType = table.Column<string>(type: "text", nullable: false),
                    Message = table.Column<string>(type: "text", nullable: false),
                    StackTrace = table.Column<string>(type: "text", nullable: false),
                    InnerExceptionJson = table.Column<string>(type: "jsonb", nullable: true),
                    VariablesAtCrashJson = table.Column<string>(type: "jsonb", nullable: false),
                    EnvironmentInfoJson = table.Column<string>(type: "jsonb", nullable: false),
                    IsResolved = table.Column<bool>(type: "boolean", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_SystemExceptionLogs", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_ExecutionTraces_StartedAt",
                table: "ExecutionTraces",
                column: "StartedAt");

            migrationBuilder.CreateIndex(
                name: "IX_ExternalApiCallLogs_TraceId",
                table: "ExternalApiCallLogs",
                column: "TraceId");

            migrationBuilder.CreateIndex(
                name: "IX_FunctionStepLogs_TraceId",
                table: "FunctionStepLogs",
                column: "TraceId");

            migrationBuilder.CreateIndex(
                name: "IX_PipelineStageTelemetries_JobId",
                table: "PipelineStageTelemetries",
                column: "JobId");

            migrationBuilder.CreateIndex(
                name: "IX_PipelineStageTelemetries_TraceId",
                table: "PipelineStageTelemetries",
                column: "TraceId");

            migrationBuilder.CreateIndex(
                name: "IX_SystemExceptionLogs_IsResolved_CreatedAt",
                table: "SystemExceptionLogs",
                columns: new[] { "IsResolved", "CreatedAt" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "ExecutionTraces");

            migrationBuilder.DropTable(
                name: "ExternalApiCallLogs");

            migrationBuilder.DropTable(
                name: "FunctionStepLogs");

            migrationBuilder.DropTable(
                name: "PipelineStageTelemetries");

            migrationBuilder.DropTable(
                name: "SystemExceptionLogs");
        }
    }
}
