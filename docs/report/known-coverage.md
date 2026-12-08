# Known coverage: what the inspection layer does and does not see

Scope: `origin/main` at `eed8b5d`. This note records what was searched, what was found, and what
remains unverified. It exists so a coverage claim can be checked against the code rather than a slide.

## 1. Tool calls (function calling)

Claim under review: the platform inspects the tool calls a model makes, not only the prompt and the
reply. That claim is **unverified**. The presentation deck it comes from is not on `main`, so the
claim's exact wording could not be read.

Search performed over all 620 tracked files:

```
git grep -l -i -E 'tool_call|toolCall|function_call|functionCall|tool_choice|toolChoice|tools:|executeTool|invokeTool|callTool|dispatchTool|tool_result|mcp'
```

Per-term counts restricted to source trees (`backend/src`, `backend/tests`, `ai_service`, `frontend/src`,
`endpoint-agent`, `browser-extension`, `scripts`): zero files for every tool-call term. `mcp` matches one
file, `backend/package-lock.json`, which is a dependency name, not a code path. Across `*.py`, `*.js`,
`*.cjs`, `*.ts` and `*.tsx` the same expression returns nothing.

The only matches anywhere in the repository are documentation and notebooks:
`ai_service/social_engineering/training/phase9_colab_v3.ipynb`, `docs/reference/EASP_fixed (1).ipynb`,
`docs/reference/EASP_fixed (1) (ddddd1).ipynb`, `docs/reference/AI_Subsystem_Proposal_and_SRS_v2.md`,
`docs/nuvora-ai-workspace.md`, `docs/source-baseline.md`, `docs/EASP-Complete-User-Guide.html`,
`frontend/public/easp-complete-guide.html`, `docs/diagrams/ai_inspection_local_llm_guide_ar.pdf`.

Conclusion: there is no tool-call execution point in this repository. The gateway builds one prompt,
sends it, and inspects the reply (`backend/src/services/gatewayService.js`, `chatCore`). There is no tool
schema, no loop that receives a tool call, and no handler that could inspect one. A claim that tool calls
are covered describes something outside this codebase.

Where such a point would have to live, if it is built later: inside `chatCore` in
`backend/src/services/gatewayService.js`, between the outbound model call and the return, so that a tool
request passes the same DLP and policy path as the prompt. `ai_service/dlp/engine.py` would be the
inspector it calls.

## 2. Streaming responses

`gatewayService.js` has no streaming path: no server-sent events, no chunked forwarding, one reply object.
`ai_service/dlp/engine.py` exposes `restore_text` for a complete string only.

Gap: if streaming is added, restoring tokens per chunk breaks any token split across a chunk boundary,
and a chunk that ends mid-token would be delivered with the token either unreplaced or truncated. Any
streaming implementation needs to buffer to token boundaries before restore, and needs its own tests.

## 3. Unverified items carried forward

- The deck claim about tool-call inspection: unverified, deck not on `main`.
- Streaming restore: not implemented, so not testable; recorded above as a design gap.
- Database-dependent controls (saved-conversation ciphertext at rest, audit collection contents,
  incident export scoping, single delivery per logical request, MFA-toggle race): the tests exist but
  were not executed in the review environment, which had no MongoDB.
