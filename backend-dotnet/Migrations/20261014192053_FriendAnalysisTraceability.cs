using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace EASP.API.Migrations
{
    /// <inheritdoc />
    public partial class FriendAnalysisTraceability : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "AnalysisId",
                table: "Incidents",
                type: "nvarchar(64)",
                maxLength: 64,
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "AssignedToUserId",
                table: "Incidents",
                type: "int",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "AssignedToUsername",
                table: "Incidents",
                type: "nvarchar(100)",
                maxLength: 100,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Disposition",
                table: "Incidents",
                type: "nvarchar(30)",
                maxLength: 30,
                nullable: false,
                defaultValue: "UNRESOLVED");

            migrationBuilder.AddColumn<string>(
                name: "EvidenceJson",
                table: "Incidents",
                type: "nvarchar(max)",
                nullable: false,
                defaultValue: "{}");

            migrationBuilder.AddColumn<string>(
                name: "IncidentId",
                table: "Incidents",
                type: "nvarchar(64)",
                maxLength: 64,
                nullable: false,
                defaultValue: "");

            migrationBuilder.CreateTable(
                name: "Analyses",
                columns: table => new
                {
                    Id = table.Column<int>(type: "int", nullable: false)
                        .Annotation("SqlServer:Identity", "1, 1"),
                    AnalysisId = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    AnalysisType = table.Column<string>(type: "nvarchar(30)", maxLength: 30, nullable: false),
                    UserId = table.Column<int>(type: "int", nullable: false),
                    Username = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: false),
                    FusedRisk = table.Column<double>(type: "float", nullable: false),
                    RiskLevel = table.Column<string>(type: "nvarchar(10)", maxLength: 10, nullable: false),
                    PolicyAction = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: false),
                    PolicyName = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: true),
                    IncidentId = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: true),
                    AuditLogId = table.Column<int>(type: "int", nullable: true),
                    ContributingFactorsJson = table.Column<string>(type: "nvarchar(max)", nullable: false, defaultValue: "{}"),
                    FindingsJson = table.Column<string>(type: "nvarchar(max)", nullable: false, defaultValue: "{}"),
                    EvidenceJson = table.Column<string>(type: "nvarchar(max)", nullable: false, defaultValue: "{}"),
                    ProcessingMetadataJson = table.Column<string>(type: "nvarchar(max)", nullable: false, defaultValue: "{}"),
                    CreatedAt = table.Column<DateTime>(type: "datetime2", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Analyses", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Incidents_AnalysisId",
                table: "Incidents",
                column: "AnalysisId");

            migrationBuilder.CreateIndex(
                name: "IX_Incidents_Disposition",
                table: "Incidents",
                column: "Disposition");

            // Preserve historical numeric IDs and populate each row before the unique index.
            migrationBuilder.Sql("UPDATE [Incidents] SET [IncidentId] = 'INC-' + CASE WHEN [Id] < 10000 THEN RIGHT('0000' + CAST([Id] AS varchar(20)), 4) ELSE CAST([Id] AS varchar(20)) END WHERE [IncidentId] = '';" );

            migrationBuilder.CreateIndex(
                name: "IX_Incidents_IncidentId",
                table: "Incidents",
                column: "IncidentId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Analyses_AnalysisId",
                table: "Analyses",
                column: "AnalysisId",
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_Analyses_CreatedAt",
                table: "Analyses",
                column: "CreatedAt");

            migrationBuilder.CreateIndex(
                name: "IX_Analyses_IncidentId",
                table: "Analyses",
                column: "IncidentId");

            migrationBuilder.CreateIndex(
                name: "IX_Analyses_UserId",
                table: "Analyses",
                column: "UserId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            throw new InvalidOperationException("Rollback would delete analysis history. Restore application files while retaining the additive schema.");
        }
    }
}
