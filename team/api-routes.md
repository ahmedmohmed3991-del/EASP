# API source inventory

Paths below are router-relative. Prefixes are mounted in [server.js](../backend/src/server.js). Arrays and dynamically generated routes must be read in source. Request/response examples and validations are in each handler and apiClient.js.

| Method | Router path | Source |
|---|---|---|
| GET | `'/'` | [approvals.js:18](../backend/src/routes/approvals.js#L18) |
| POST | `'/'` | [approvals.js:25](../backend/src/routes/approvals.js#L25) |
| POST | `'/:id/review'` | [approvals.js:42](../backend/src/routes/approvals.js#L42) |
| POST | `'/:id/use'` | [approvals.js:57](../backend/src/routes/approvals.js#L57) |
| GET | `'/'` | [auditLogs.js:18](../backend/src/routes/auditLogs.js#L18) |
| GET | `'/verify'` | [auditLogs.js:68](../backend/src/routes/auditLogs.js#L68) |
| POST | `'/register'` | [auth.js:17](../backend/src/routes/auth.js#L17) |
| POST | `'/login'` | [auth.js:22](../backend/src/routes/auth.js#L22) |
| POST | `'/refresh'` | [auth.js:23](../backend/src/routes/auth.js#L23) |
| GET | `'/me'` | [auth.js:26](../backend/src/routes/auth.js#L26) |
| POST | `'/logout'` | [auth.js:27](../backend/src/routes/auth.js#L27) |
| GET | `'/'` | [confidential.js:15](../backend/src/routes/confidential.js#L15) |
| POST | `'/'` | [confidential.js:29](../backend/src/routes/confidential.js#L29) |
| POST | `'/documents'` | [confidential.js:34](../backend/src/routes/confidential.js#L34) |
| PATCH | `'/:id'` | [confidential.js:44](../backend/src/routes/confidential.js#L44) |
| GET | `'/'` | [conversations.js:13](../backend/src/routes/conversations.js#L13) |
| POST | `'/'` | [conversations.js:26](../backend/src/routes/conversations.js#L26) |
| GET | `'/:id'` | [conversations.js:34](../backend/src/routes/conversations.js#L34) |
| PATCH | `'/:id'` | [conversations.js:39](../backend/src/routes/conversations.js#L39) |
| DELETE | `'/:id'` | [conversations.js:48](../backend/src/routes/conversations.js#L48) |
| POST | `'/:id/messages'` | [conversations.js:51](../backend/src/routes/conversations.js#L51) |
| POST | `'/'` | [detectionFeedback.js:8](../backend/src/routes/detectionFeedback.js#L8) |
| GET | `'/'` | [detectionFeedback.js:18](../backend/src/routes/detectionFeedback.js#L18) |
| PATCH | `'/:id'` | [detectionFeedback.js:22](../backend/src/routes/detectionFeedback.js#L22) |
| POST | `'/claim'` | [endpoints.js:29](../backend/src/routes/endpoints.js#L29) |
| POST | `'/heartbeat'` | [endpoints.js:57](../backend/src/routes/endpoints.js#L57) |
| POST | `'/scan'` | [endpoints.js:70](../backend/src/routes/endpoints.js#L70) |
| GET | `'/quality'` | [endpoints.js:92](../backend/src/routes/endpoints.js#L92) |
| GET | `'/devices'` | [endpoints.js:96](../backend/src/routes/endpoints.js#L96) |
| GET | `'/scans'` | [endpoints.js:97](../backend/src/routes/endpoints.js#L97) |
| GET | `'/classification'` | [endpoints.js:101](../backend/src/routes/endpoints.js#L101) |
| PUT | `'/classification'` | [endpoints.js:102](../backend/src/routes/endpoints.js#L102) |
| POST | `'/devices'` | [endpoints.js:106](../backend/src/routes/endpoints.js#L106) |
| POST | `'/devices/:id/revoke'` | [endpoints.js:115](../backend/src/routes/endpoints.js#L115) |
| GET | `'/'` | [evaluation.js:18](../backend/src/routes/evaluation.js#L18) |
| GET | `'/compare'` | [evaluation.js:22](../backend/src/routes/evaluation.js#L22) |
| POST | `'/run'` | [evaluation.js:30](../backend/src/routes/evaluation.js#L30) |
| POST | `'/voice'` | [evaluation.js:50](../backend/src/routes/evaluation.js#L50) |
| POST | `'/voice-batch'` | [evaluation.js:81](../backend/src/routes/evaluation.js#L81) |
| GET | `'/status'` | [gateway.js:19](../backend/src/routes/gateway.js#L19) |
| POST | `'/voice/transcribe'` | [gateway.js:25](../backend/src/routes/gateway.js#L25) |
| POST | `'/browser/inspect'` | [gateway.js:43](../backend/src/routes/gateway.js#L43) |
| POST | `['/chat', '/browser/chat', '/chat/preview', '/browser/preview']` | [gateway.js:51](../backend/src/routes/gateway.js#L51) |
| POST | `['/documents/scan', '/documents/chat']` | [gateway.js:72](../backend/src/routes/gateway.js#L72) |
| GET | `'/events'` | [gateway.js:99](../backend/src/routes/gateway.js#L99) |
| POST | `'/invites/accept'` | [governance.js:17](../backend/src/routes/governance.js#L17) |
| GET | `'/browser'` | [governance.js:35](../backend/src/routes/governance.js#L35) |
| GET | `'/alerts'` | [governance.js:41](../backend/src/routes/governance.js#L41) |
| GET | `'/settings'` | [governance.js:48](../backend/src/routes/governance.js#L48) |
| PUT | `'/settings'` | [governance.js:59](../backend/src/routes/governance.js#L59) |
| GET | `'/invites'` | [governance.js:76](../backend/src/routes/governance.js#L76) |
| POST | `'/invites'` | [governance.js:80](../backend/src/routes/governance.js#L80) |
| DELETE | `'/invites/:id'` | [governance.js:91](../backend/src/routes/governance.js#L91) |
| GET | `'/'` | [health.js:6](../backend/src/routes/health.js#L6) |
| GET | `'/ai'` | [health.js:7](../backend/src/routes/health.js#L7) |
| GET | `'/'` | [incidentOperations.js:9](../backend/src/routes/incidentOperations.js#L9) |
| PUT | `'/'` | [incidentOperations.js:15](../backend/src/routes/incidentOperations.js#L15) |
| GET | `'/'` | [incidents.js:76](../backend/src/routes/incidents.js#L76) |
| GET | `'/groups'` | [incidents.js:112](../backend/src/routes/incidents.js#L112) |
| GET | `'/:id/timeline'` | [incidents.js:122](../backend/src/routes/incidents.js#L122) |
| GET | `'/:id/report'` | [incidents.js:139](../backend/src/routes/incidents.js#L139) |
| GET | `'/:id'` | [incidents.js:157](../backend/src/routes/incidents.js#L157) |
| PATCH | `'/:id'` | [incidents.js:180](../backend/src/routes/incidents.js#L180) |
| GET | `'/'` | [metrics.js:16](../backend/src/routes/metrics.js#L16) |
| GET | `'/'` | [mfa.js:14](../backend/src/routes/mfa.js#L14) |
| POST | `'/:action'` | [mfa.js:15](../backend/src/routes/mfa.js#L15) |
| POST | `['/preview', '/export']` | [pdfProtection.js:17](../backend/src/routes/pdfProtection.js#L17) |
| GET | `'/'` | [policies.js:15](../backend/src/routes/policies.js#L15) |
| POST | `'/simulate'` | [policies.js:20](../backend/src/routes/policies.js#L20) |
| POST | `'/'` | [policies.js:64](../backend/src/routes/policies.js#L64) |
| PUT | `'/:id'` | [policies.js:65](../backend/src/routes/policies.js#L65) |
| GET | `'/alerts'` | [similarity.js:13](../backend/src/routes/similarity.js#L13) |
| PATCH | `'/alerts/:id'` | [similarity.js:17](../backend/src/routes/similarity.js#L17) |
| POST | `'/check'` | [similarity.js:22](../backend/src/routes/similarity.js#L22) |
| POST | `'/:id'` | [similarity.js:27](../backend/src/routes/similarity.js#L27) |
| DELETE | `'/:id'` | [similarity.js:41](../backend/src/routes/similarity.js#L41) |

## Contract ownership

Frontend/Backend: frontend/src/services/apiClient.js and securityContract.js.
Backend/AI: backend/src/services/aiContract.js and aiServiceClient.js.
DLP spans refer to original Python code-point offsets; preserve the Node conversion/validation logic for emoji and Arabic.
Audio scores are probabilities in [0,1]; voice_deepfake.success and model_loaded must be true for a real successful pipeline response. Missing model is an error, never a fabricated score.
