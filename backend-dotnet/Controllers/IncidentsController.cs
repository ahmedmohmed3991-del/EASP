using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using EASP.API.Data;
using EASP.API.Services;
using System.Text.Json;

namespace EASP.API.Controllers
{
    [ApiController]
    [Route("api/v1/incidents")]
    [Authorize]
    public class IncidentsController : ControllerBase
    {
        private readonly AppDbContext _db;

        private readonly AuditService _audit;
        public IncidentsController(AppDbContext db, AuditService audit) { _db = db; _audit = audit; }

        private string GetRole() => User.FindFirst(System.Security.Claims.ClaimTypes.Role)?.Value ?? "Employee";

        // GET /api/v1/incidents
        [HttpGet]
        public async Task<IActionResult> GetIncidents(
            [FromQuery] string? status = null,
            [FromQuery] string? severity = null,
            [FromQuery] int page = 1,
            [FromQuery] int limit = 50,
            [FromQuery] string? disposition = null)
        {
            var role = GetRole();
            if (!new[] { "Analyst", "Administrator" }.Contains(role))
                return StatusCode(403, new { status = "error", error = "Insufficient permissions" });

            page = Math.Max(1, page);
            limit = Math.Clamp(limit, 1, 100);
            var query = _db.Incidents.AsNoTracking();
            if (!string.IsNullOrWhiteSpace(disposition)) query = query.Where(i => i.Disposition == disposition.ToUpper());
            if (!string.IsNullOrWhiteSpace(status)) query = query.Where(i => i.Status == status.ToUpper());
            if (!string.IsNullOrWhiteSpace(severity)) query = query.Where(i => i.Severity == severity.ToUpper());

            var total = await query.CountAsync();
            var rawIncidents = await query
                .OrderByDescending(i => i.CreatedAt).ThenByDescending(i => i.Id)
                .Skip((int)Math.Min((long)(page - 1) * limit, int.MaxValue))
                .Take(limit)
                .ToListAsync();

            var incidents = rawIncidents.Select(i =>
            {
                List<IncidentNoteDto> notesList = new();
                if (!string.IsNullOrWhiteSpace(i.NotesJson))
                {
                    try
                    {
                        notesList = JsonSerializer.Deserialize<List<IncidentNoteDto>>(i.NotesJson) ?? new();
                    }
                    catch { }
                }

                return new
                {
                    incidentId = i.IncidentId,
                    id = i.Id,
                    createdAt = i.CreatedAt.ToString("o"),
                    category = i.Source ?? "DLP_VIOLATION",
                    severity = i.Severity,
                    riskScore = i.RiskScore,
                    actionTaken = i.ActionTaken,
                    status = i.Status,
                    disposition = i.Disposition,
                    analysisId = i.AnalysisId,
                    description = i.Title,
                    assignedTo = i.AssignedToUsername ?? "Security SOC",
                    assignedToUserId = i.AssignedToUserId,
                    auditLogId = i.AuditLogId?.ToString(),
                    riskBreakdown = new
                    {
                        voiceRisk = i.VoiceRisk,
                        socialRisk = i.SocialRisk,
                        dlpRisk = i.DlpSensitivity
                    },
                    notes = notesList
                };
            }).ToList();

            return Ok(new
            {
                status = "success",
                data = new
                {
                    incidents,
                    total,
                    totalPages = (int)Math.Ceiling((double)total / limit),
                    page,
                    limit
                }
            });
        }

        // PATCH /api/v1/incidents/{id}
        [HttpPatch("{id}")]
        public async Task<IActionResult> UpdateIncident(string id, [FromBody] UpdateIncidentRequest req)
        {
            var role = GetRole();
            if (!new[] { "Analyst", "Administrator" }.Contains(role))
                return StatusCode(403, new { status = "error", error = "Insufficient permissions" });

            var incident = await _db.Incidents.FirstOrDefaultAsync(i => i.IncidentId == id);
            if (incident == null)
            {
                var legacyId = id.StartsWith("INC-", StringComparison.OrdinalIgnoreCase) ? id[4..] : id;
                if (int.TryParse(legacyId, out var numericId)) incident = await _db.Incidents.FindAsync(numericId);
            }
            if (incident == null)
                return NotFound(new { status = "error", error = "Incident not found" });

            var status = req.Status?.ToUpperInvariant();
            var disposition = req.Disposition?.ToUpperInvariant();
            if (status != null && !new[] { "OPEN", "INVESTIGATING", "RESOLVED", "DISMISSED", "FALSE_POSITIVE" }.Contains(status))
                return BadRequest(new { status = "error", error = "Invalid incident status" });
            if (disposition != null && !new[] { "UNRESOLVED", "CONFIRMED_FINDING", "FALSE_POSITIVE", "NO_ACTION_REQUIRED" }.Contains(disposition))
                return BadRequest(new { status = "error", error = "Invalid incident disposition" });
            if (status == "FALSE_POSITIVE" && disposition != null && disposition != "FALSE_POSITIVE")
                return BadRequest(new { status = "error", error = "Conflicting incident disposition" });
            if (req.Note?.Length > 4000) return BadRequest(new { status = "error", error = "Note is too long" });

            EASP.API.Models.User? assignee = null;
            if (req.AssignedTo != null)
            {
                assignee = await _db.Users.SingleOrDefaultAsync(u => u.Username == req.AssignedTo && u.IsActive &&
                    (u.Role == "Analyst" || u.Role == "Administrator"));
                if (assignee == null) return BadRequest(new { status = "error", error = "Assign to an active analyst or administrator" });
            }

            var previousStatus = incident.Status;
            var previousDisposition = incident.Disposition;
            var previousAssignee = incident.AssignedToUserId;
            if (status == "FALSE_POSITIVE") { status = "RESOLVED"; disposition = "FALSE_POSITIVE"; }
            if (status != null)
            {
                incident.Status = status;
                incident.ResolvedAt = status is "RESOLVED" or "DISMISSED" ? incident.ResolvedAt ?? DateTime.UtcNow : null;
            }
            if (disposition != null) incident.Disposition = disposition;
            if (assignee != null) { incident.AssignedToUserId = assignee.Id; incident.AssignedToUsername = assignee.Username; }

            if (!string.IsNullOrWhiteSpace(req.Note))
            {
                var notes = new List<IncidentNoteDto>();
                if (!string.IsNullOrWhiteSpace(incident.NotesJson))
                {
                    try { notes = JsonSerializer.Deserialize<List<IncidentNoteDto>>(incident.NotesJson) ?? new(); }
                    catch (JsonException) { return Conflict(new { status = "error", error = "Existing notes could not be read; no update saved" }); }
                }
                var username = User.FindFirst("username")?.Value ?? "Analyst";
                notes.Add(new IncidentNoteDto { Author = username, Note = req.Note, Timestamp = DateTime.UtcNow.ToString("o") });
                incident.NotesJson = JsonSerializer.Serialize(notes);
            }

            // Save the incident and audit event together in the audit writer transaction.
            // Notes are stored only on the incident; never duplicate their content in the ledger.
            await _audit.LogEventAsync("INCIDENT_UPDATED", incident.ActionTaken,
                int.Parse(User.FindFirst("userId")!.Value), User.FindFirst("username")?.Value ?? "Analyst",
                role, HttpContext.Connection.RemoteIpAddress?.ToString() ?? "unknown", incident.RiskScore, incident.RiskLevel,
                JsonSerializer.Serialize(new { incidentId = incident.IncidentId, incident.AnalysisId,
                    previousStatus, status = incident.Status, previousDisposition, disposition = incident.Disposition,
                    previousAssignee, assignedToUserId = incident.AssignedToUserId, noteAdded = !string.IsNullOrWhiteSpace(req.Note) }));
            return Ok(new
            {
                status = "success",
                message = "Incident updated successfully",
                data = new
                {
                    incidentId = incident.IncidentId,
                    incident.Status,
                    incident.Disposition,
                    assignedTo = incident.AssignedToUsername,
                    incident.ResolvedAt
                }
            });
        }
    }

    public class IncidentNoteDto
    {
        public string? Author { get; set; }
        public string? Note { get; set; }
        public string? Timestamp { get; set; }
    }

    public record UpdateIncidentRequest(string? Status, string? Note, string? Disposition = null, string? AssignedTo = null);
}
