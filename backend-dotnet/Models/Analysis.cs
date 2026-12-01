using System.ComponentModel.DataAnnotations;

namespace EASP.API.Models
{
    public class Analysis
    {
        [Key]
        public int Id { get; set; }

        [Required, MaxLength(64)]
        public string AnalysisId { get; set; } = string.Empty;

        [Required, MaxLength(30)]
        public string AnalysisType { get; set; } = string.Empty;
        // PROMPT_SCAN | CALL_ANALYSIS

        public int UserId { get; set; }

        [MaxLength(100)]
        public string Username { get; set; } = "anonymous";

        public double FusedRisk { get; set; }

        [Required, MaxLength(10)]
        public string RiskLevel { get; set; } = "LOW";
        // LOW | MEDIUM | HIGH

        [Required, MaxLength(20)]
        public string PolicyAction { get; set; } = "ALLOW";
        // ALLOW | REDACT | ESCALATE | BLOCK

        [MaxLength(200)]
        public string? PolicyName { get; set; }

        [MaxLength(64)]
        public string? IncidentId { get; set; }

        public int? AuditLogId { get; set; }

        public string ContributingFactorsJson { get; set; } = "{}";

        public string FindingsJson { get; set; } = "{}";

        public string EvidenceJson { get; set; } = "{}";

        public string ProcessingMetadataJson { get; set; } = "{}";

        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    }
}
