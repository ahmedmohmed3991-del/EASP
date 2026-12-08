# Fail-closed entry points

Every entry point that can reach a model is recorded here with what it does when inspection
fails. "Forwarded" means the request reached the model provider. The verdicts come from the
code paths named in the last column; the Node test `backend/tests/failClosed.test.js` asserts
the verdicts it can reach without a database.

The test is Node rather than `ai_service/tests/test_fail_closed_paths.py` because all eight
entry points are Express routes in `backend/src/routes`, so a Python test cannot call them.

The four conditions are the same for every row: inspection down (connection refused),
inspection timing out, inspection returning garbage, and the audit write failing.

| Entry point | Route | Down | Timeout | Garbage | Audit write fails | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| Chat | `POST /gateway/chat` | Stop, 503, forwarded false | Stop, 503, forwarded false | Stop, 503, forwarded false | Stop, 503, forwarded false | `routes/gateway.js:51`, `services/gatewayService.js` `checkedDlp` and `emit('FORWARDED')` |
| Chat preview | `POST /gateway/chat/preview` | Stop, 503, forwarded false | Same | Same | Same | `routes/gateway.js:51`, `gatewayService.js` preview branch |
| Documents scan | `POST /gateway/documents/scan` | Stop, 422/503, forwarded false | Stop | Stop | Stop | `routes/gateway.js:72`, `services/aiServiceClient.js` `extractDocument` |
| Documents chat | `POST /gateway/documents/chat` | Stop, 422/503, forwarded false | Stop | Stop | Stop | `routes/gateway.js:72` |
| Browser inspect | `POST /gateway/browser/inspect` | Stop, 503, submission stays stopped | Same | Same | Same | `routes/gateway.js:43`, `gatewayService.js` |
| Voice transcribe | `POST /gateway/voice/transcribe` | 503, nothing produced | 503 | 503 | 503 | `routes/gateway.js:25`; draft transcript only, no model delivery on this path at all |
| Browser extension | `POST /gateway/browser/chat` and `/browser/preview` | Stop, 503, forwarded false | Same | Same | Same | `routes/gateway.js:45`, `:51` |
| Endpoint agent | `POST /api/v1/endpoints/scan` | 503, scan marked ERROR, verdict withheld | Same | Same | Same | `routes/endpoints.js:70`, `services/endpointInspection.js:13` |

## What makes each row fail closed

- Inspection results are validated before use. `checkedDlp` rejects a missing result, a failed
  transport result, a contract violation, an inconsistent entity and mapping count, and any
  redacted text that does not match the reported spans. Every rejection throws a 503
  `GatewayError` and the request stops.
- The audit record is written before the provider is contacted. `emit('FORWARDED', ...)` is
  awaited before `forwarded = true` and before the provider call, so a failing audit write
  throws and nothing is delivered.
- Transport failures never become success. `aiServiceClient` turns every transport error into
  `{ success: false, failure }`; there is no synthetic success result.
- Timeouts are bounded: 8 s for DLP, 125 s for document extraction, 120 s for audio.
- The endpoint agent records the failure on the scan (`status: ERROR`, reason "Complete
  inspection unavailable; sharing verdict withheld") and marks the device
  `INSPECTION_UNAVAILABLE`, so a later retry cannot read a completed verdict that was never
  computed.

## Not verified here

The verdicts above are read from the code. Running them needs the full stack (Mongo, the AI
service and the provider), which the test in `backend/tests/failClosed.test.js` provides for
the routes it can reach without a database. The three document routes and the endpoint agent
need Mongo and an enrolled device, so their rows are verified by reading until someone runs
them against the compose profile.
