# Nuvora usability improvements

Updated: 2026-10-20

## Implemented

- Search the navigation using page names and descriptions, with role-based visibility preserved.
- A short, expandable three-step guide for each workspace page.
- Keep the AI workspace mounted when switching tools so its current session and draft are retained.
- Conversation history with search, loading and empty states, retry, and editable names. Names are encrypted at rest and updates are scoped to the owner and expiry.
- Format checked AI replies as headings, lists, tables and code with a copy control. Raw HTML and remote images are not rendered.
- Clearer loading, error, retry and empty states in shared components and selected pages.
- Start prompt inspection with an empty input, clear stale results on editing, and explain the next action.
- Document workflow steps remain at review when inspection blocks or escalates the request.
- Clearer service availability labels, optional technical detail, and inline verification errors.
- Arabic translations and responsive styling for the added controls.

## Verification

- Frontend: 14 tests passed.
- Backend: 10 security checks and 75 tests passed, including encrypted conversation names and owner-scoped updates.
- Production frontend build passed. Vite reports a JavaScript chunk above its 500 kB advisory threshold (560.52 kB before gzip).
- Follow-up startup verification: the standard native startup script completed with voice enabled. The web interface, backend, MongoDB, inspection service and Ollama are running; inspection health reports voice ready and Arabic/English OCR. The configured demo-folder endpoint agent also started.
- Live Chrome check: employee login succeeded, a benign chat request passed inspection and received a checked reply in 7.6 seconds. Screenshot: `previews/nuvora-running-2026-10-20.png`. This resolves the earlier startup blocker; exhaustive interaction checks across all pages remain pending.

These results verify automated behavior and compilation; they do not establish complete visual or assistive-technology coverage across every page.
