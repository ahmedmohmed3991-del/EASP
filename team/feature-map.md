# Screen and function map

Generated from current source. Read the linked source for field validation and permissions. Relative links open actual implementation.

| Screen | API groups used directly | Components / imported helpers |
|---|---|---|
| [AcceptInvitePage](../frontend/src/pages/AcceptInvitePage.jsx) | governanceApi | ../services/apiClient |
| [AccountSecurityPage](../frontend/src/pages/AccountSecurityPage.jsx) | mfaApi | ../components/Locale, ../services/apiClient |
| [ApprovalsPage](../frontend/src/pages/ApprovalsPage.jsx) | approvalApi | ../components/FormattedReply, ../components/Locale, ../components/PageFeedback, ../services/apiClient |
| [AuditLogPage](../frontend/src/pages/AuditLogPage.jsx) | auditApi | ../services/apiClient |
| [ConfidentialReferences](../frontend/src/pages/ConfidentialReferences.jsx) | confidentialApi | ../components/SimilarityLab, ../services/apiClient |
| [DemoPage](../frontend/src/pages/DemoPage.jsx) | gatewayApi | ../components/Locale, ../components/PdfRedaction, ../components/ProtectionSummary, ../components/ReplySpeech, ../components/VoiceComposer, ../services/apiClient |
| [DetectionQualityPage](../frontend/src/pages/DetectionQualityPage.jsx) | endpointApi | ../components/Locale, ../components/PageFeedback, ../services/apiClient |
| [DocumentDlpPage](../frontend/src/pages/DocumentDlpPage.jsx) | gatewayApi | ../components/DecisionDetails, ../components/FormattedReply, ../components/Locale, ../components/PdfRedaction, ../components/ProtectionSummary, ../services/apiClient, ../services/scanReceipt |
| [EndpointDevicesPage](../frontend/src/pages/EndpointDevicesPage.jsx) | endpointApi | ../services/apiClient |
| [EvaluationLabPage](../frontend/src/pages/EvaluationLabPage.jsx) | evaluationApi, feedbackApi | ../../../backend/src/data/evaluation/egypt-credentials-v1.json, ../components/Locale, ../components/VoiceBatchEvaluation, ../services/apiClient, ../services/feedbackWorklist |
| [IncidentDeskPage](../frontend/src/pages/IncidentDeskPage.jsx) | incidentApi | ../components/IncidentOperations, ../components/Locale, ../services/apiClient, ./IncidentTimeline |
| [IncidentTimeline](../frontend/src/pages/IncidentTimeline.jsx) | incidentApi | ../services/apiClient |
| [LiveActivityPage](../frontend/src/pages/LiveActivityPage.jsx) | gatewayApi, governanceApi | ../components/Icon, ../services/apiClient |
| [LoginPage](../frontend/src/pages/LoginPage.jsx) | authApi | ../components/Icon, ../components/Locale, ../components/SignalArtwork, ../services/apiClient |
| [NuvoraAiPage](../frontend/src/pages/NuvoraAiPage.jsx) | See child components | ../components/Icon, ../components/Locale, ./DocumentDlpPage, ./SecureChatPage |
| [PlatformMetricsPage](../frontend/src/pages/PlatformMetricsPage.jsx) | metricsApi | ../../../docs/evaluation/delivery-latest.json, ../services/apiClient |
| [PolicyGovernancePage](../frontend/src/pages/PolicyGovernancePage.jsx) | policyApi | ../services/apiClient |
| [PromptScannerPage](../frontend/src/pages/PromptScannerPage.jsx) | securityApi | ../components/Locale, ../services/apiClient |
| [ProtectionScopePage](../frontend/src/pages/ProtectionScopePage.jsx) | See child components | ../components/Locale |
| [SecureChatPage](../frontend/src/pages/SecureChatPage.jsx) | approvalApi, conversationApi, gatewayApi | ../components/DecisionDetails, ../components/FormattedReply, ../components/Icon, ../components/Locale, ../components/PageFeedback, ../components/ProtectionSummary, ../components/ReplySpeech, ../components/VoiceComposer, ../services/apiClient |
| [SystemStatusPage](../frontend/src/pages/SystemStatusPage.jsx) | See child components | ../components/Locale, ../components/StatusRow.jsx, ../services/healthService.js |
| [TeamSettingsPage](../frontend/src/pages/TeamSettingsPage.jsx) | governanceApi | ../services/apiClient, ./ConfidentialReferences |
| [VoiceDeepfakePage](../frontend/src/pages/VoiceDeepfakePage.jsx) | securityApi | ../components/AudioAnalysisResults, ../components/Icon, ../components/Locale, ../services/apiClient, ../services/audioAnalysis |

## Entry points

- [App, navigation and roles](../frontend/src/App.jsx)
- [All API methods and request bodies](../frontend/src/services/apiClient.js)
- [Security response validation](../frontend/src/services/securityContract.js)
- [Theme variables and layout](../frontend/src/styles.css)
- [Backend route mounts](../backend/src/server.js)
- [AI response contract](../backend/src/services/aiContract.js)
- [DLP gateway endpoints](../ai_service/gateway_app.py)

## Main workflows

Chat: NuvoraAiPage → conversation/gateway API → gatewayService → DLP + policy + provider → output DLP → UI.
Prompt scan: PromptScannerPage → securityApi → routes/security.js → AI transport + policy → validated security response.
Voice: VoiceDeepfakePage → securityApi.analyzeCall → Python /audio/analyze → detector + transcript + DLP/social → AudioAnalysisResults.
Documents: NuvoraAiPage/DocumentDlpPage → gateway document endpoint → extraction + DLP; PDF export uses pdfApi/PdfRedaction.
Incidents: IncidentDeskPage/IncidentTimeline → incidentApi → owner/role checks + models + incidentOperations.

Child components may make additional API calls. This inventory is navigation assistance, not a replacement for reading handlers.
