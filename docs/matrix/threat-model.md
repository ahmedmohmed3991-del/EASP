# EASP evaluation threat model

The evaluation follows protected data from a browser or enabled extension through the gateway, inspection, model, storage, and export. Cell IDs identify planned checks in the [defensive evaluation matrix](../../data/matrix/matrix.csv). A listed cell identifies a coverage target. Runtime enforcement must be established by its evidence.

## Browser

The EASP browser session sends authenticated chat, document, or voice input and receives the decision, displayable response, or download. The submitting user and client can see values entered locally. The gateway authorizes its routes, limits delivery requests, and sets no-store responses. These controls apply to requests that enter the EASP application.

Cells **C1**, **C2**, **C6**, **D1**, **D2**, **D3**, **D4**, **D5**, **D6**, **K7**, and **K12**. [Gateway routes](../../backend/src/routes/gateway.js)

## Extension

The extension can see content within its enabled browser permissions and sends supported inspection requests to the configured gateway. The gateway checks the authenticated identity. Coverage depends on the extension being enabled and handling the interaction. An extension-disabled browser receives no enforcement from the extension.

Cells **C7**, **K6**, and **K9**. [Extension permissions](../../browser-extension/manifest.json) · [Gateway routes](../../backend/src/routes/gateway.js)

## Gateway

The gateway sees incoming content, authenticated identity, policy inputs, and inspection results. It applies the decision before model delivery, treats inspection failure as an error on the protected chat path, and limits access to event reads by role. The evaluation separately checks unavailable dependencies, request limits, and delivery consistency. A uniform guarantee across entry points still requires evidence.

Cells **P13**, **C1**, **C6**, **C8**, **K1**, **K2**, **K3**, **K4**, **K5**, **K8**, **K9**, **K10**, and **K11**. [Gateway routes](../../backend/src/routes/gateway.js) · [Gateway service](../../backend/src/services/gatewayService.js)

## Inspection service

The backend sends eligible text or extracted document content to the internal inspection service. That service can read the content it inspects. The gateway deployment keeps the service on the Compose network, and the inspection application uses an internal request boundary. Inspection coverage is bounded by supported extraction, recognition, and language behavior. Standalone names and dotless Arabic have separate scope decisions.

Cells **P1**, **P2**, **P3**, **P4**, **P5**, **P6**, **P7**, **P8**, **P9**, **P10**, **P11**, **P12**, **P14**, **P15**, **P16**, **P17**, **C2**, **C3**, **C4**, **C5**, **K1**, **K2**, **K3**, **D1**, **D2**, **D3**, **D4**, **D5**, and **D6**. [Inspection application](../../ai_service/gateway_app.py) · [Gateway Compose](../../compose.gateway.yml) · [Production Compose](../../compose.production.yml)

## Model provider

The provider receives the prompt sent by the gateway after its input decision and returns a response to the gateway. The configured provider can read what it receives. The gateway inspects the generated response on the protected chat path before delivery. The provider client uses a single response. Streaming enforcement remains outside the current path.

Cells **P13**, **C1**, **C6**, **K3**, **K11**, and **D6**. [Gateway service](../../backend/src/services/gatewayService.js) · [Model provider client](../../backend/src/services/llmProvider.js)

## Database

Conversation storage holds sealed entries and titles alongside record metadata. The backend processes authorized conversation reads. Database operators can see stored records and metadata. The listed cells cover application-level access and persistence. Operator-level reads remain untested. Audit access through the backend is limited by role. Protection depends on the separation of database access from the application's keys and authorized read paths.

Cells **C9**, **C12**, **K4**, **K8**, **K9**, and **K10**. [Conversation model](../../backend/src/models/Conversation.js) · [Conversation routes](../../backend/src/routes/conversations.js) · [Audit routes](../../backend/src/routes/auditLogs.js) · [Production Compose](../../compose.production.yml)

## Export

PDF protection and audit evidence can cross the system boundary as downloadable output. The PDF route authenticates the requesting user, while the audit route requires Analyst or Administrator. A recipient can retain a downloaded artifact. Authentication and redaction processing alone leave artifact-level removal to be verified, including readable content outside the visible page.

Cells **C8**, **C10**, **C11**, **C12**, and **C13**. [PDF protection route](../../backend/src/routes/pdfProtection.js) · [Audit routes](../../backend/src/routes/auditLogs.js)
