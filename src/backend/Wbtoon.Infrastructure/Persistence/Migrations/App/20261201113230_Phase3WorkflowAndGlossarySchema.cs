using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Pgvector;

#nullable disable

namespace Wbtoon.Infrastructure.Persistence.Migrations.App
{
    /// <inheritdoc />
    public partial class Phase3WorkflowAndGlossarySchema : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "IsPaused",
                table: "TranslationJobs",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "LastHeartbeatAt",
                table: "TranslationJobs",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "RetryCount",
                table: "TranslationJobs",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<Vector>(
                name: "Embedding",
                table: "GlossaryTerms",
                type: "vector(384)",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "ChapterNumber",
                table: "DownloadQueueItems",
                type: "numeric",
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.AddColumn<bool>(
                name: "IsPaused",
                table: "DownloadQueueItems",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<string>(
                name: "PageUrlsJson",
                table: "DownloadQueueItems",
                type: "jsonb",
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<Guid>(
                name: "SeriesId",
                table: "DownloadQueueItems",
                type: "uuid",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "SeriesTitle",
                table: "DownloadQueueItems",
                type: "character varying(300)",
                maxLength: 300,
                nullable: false,
                defaultValue: "");

            migrationBuilder.AddColumn<string>(
                name: "SourceUrl",
                table: "DownloadQueueItems",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "UpdatedAt",
                table: "DownloadQueueItems",
                type: "timestamp with time zone",
                nullable: false,
                defaultValue: new DateTimeOffset(new DateTime(1, 1, 1, 0, 0, 0, 0, DateTimeKind.Unspecified), new TimeSpan(0, 0, 0, 0, 0)));

            migrationBuilder.CreateIndex(
                name: "IX_TranslationJobs_Status_LastHeartbeatAt",
                table: "TranslationJobs",
                columns: new[] { "Status", "LastHeartbeatAt" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_TranslationJobs_Status_LastHeartbeatAt",
                table: "TranslationJobs");

            migrationBuilder.DropColumn(
                name: "IsPaused",
                table: "TranslationJobs");

            migrationBuilder.DropColumn(
                name: "LastHeartbeatAt",
                table: "TranslationJobs");

            migrationBuilder.DropColumn(
                name: "RetryCount",
                table: "TranslationJobs");

            migrationBuilder.DropColumn(
                name: "Embedding",
                table: "GlossaryTerms");

            migrationBuilder.DropColumn(
                name: "ChapterNumber",
                table: "DownloadQueueItems");

            migrationBuilder.DropColumn(
                name: "IsPaused",
                table: "DownloadQueueItems");

            migrationBuilder.DropColumn(
                name: "PageUrlsJson",
                table: "DownloadQueueItems");

            migrationBuilder.DropColumn(
                name: "SeriesId",
                table: "DownloadQueueItems");

            migrationBuilder.DropColumn(
                name: "SeriesTitle",
                table: "DownloadQueueItems");

            migrationBuilder.DropColumn(
                name: "SourceUrl",
                table: "DownloadQueueItems");

            migrationBuilder.DropColumn(
                name: "UpdatedAt",
                table: "DownloadQueueItems");
        }
    }
}
