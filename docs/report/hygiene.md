# Repository hygiene for submission

Scope: `origin/main` at `eed8b5d`, reviewed for T36. This records what was found, what was changed on
this branch, and the three items that are decisions for the repository owner rather than for a
reviewer.

## Development default secrets

Two development defaults are still in the tree on `main`, in `backend/src/config/env.js`:

- line 16, `JWT_SECRET`, falls back to a fixed development string when the environment variable is unset;
- line 18, `JWT_REFRESH_SECRET`, does the same.

They are guarded, not removed, by the work on branch `codex/t13-production-secrets`, which refuses to
start when `NODE_ENV` is production and either value is missing or still the development default, and
names the offending variable without printing it. That branch must merge before the submission tag is
cut; this branch deliberately does not touch the same file, so the two do not conflict.

## Duplicate reference artefacts

These files are superseded and are proposed for deletion, not deleted here, because deleting files
that are referenced from the README and from older documents is the owner's call:

- `docs/reference/EASP_fixed (1).ipynb` and `docs/reference/EASP_fixed (1) (ddddd1).ipynb`, both copies of a
  reference notebook that `docs/source-baseline.md` already describes as historical;
- `docs/EASP-Complete-User-Guide.docx` and `.html`, generated from the same source and superseded by the
  current guides.

The README already says that reference proposals, notebooks and older rendered guides describe
historical plans and must not substitute for current measured results, so the risk of deleting them is
low but not zero.

## README against what runs

The README names the stack that actually runs: `docker-compose.yml` for the development stack and
`compose.gateway.yml` for the gateway stack (MongoDB, FastAPI, Ollama, backend, UI), with
`compose.production.yml` for the hardened definition. It does not describe the .NET backend as current.

## Two decisions that are not a reviewer's

1. **LICENSE.** There is no licence file in the repository. Choosing one, MIT or proprietary or
   anything else, is the owner's decision and cannot be inferred from the code. Nothing was added here.
2. **The submission tag.** `v1.0-defence` must mark the commit that contains the work. Tagging `main`
   today would point at a tree that has none of the twenty branches, so the tag belongs after the
   merges, in this order: T15, T21, T17, T27, T16, T22, T19, T20, T13, T19b, T23, then T14 and T18 once
   their base branches are in, then T24, T25, T26, T28, T29, T30 and T39. No tag was created here.
