# Authentication/MFA expert review — 2026-10-23

Scope: active Node/Express authentication middleware, MFA routes and MFA code consumption. Existing unrelated changes were preserved. No deployment or publication was performed.

## Confirmed issue: concurrent revocation could be undone by MFA (medium, high confidence)

Preconditions: an already authenticated user/session, the account password and an unused OTP/recovery code. This is an authenticated concurrency flaw, not an unauthenticated login bypass.

Before the fix, `/api/v1/mfa/verify` checked the incoming JWT once, consumed the code, then re-read the user and signed tokens with whatever `authVersion` existed at that moment. A logout/revocation occurring after authentication could therefore be upgraded into a new valid session. The disable route also performed an unconditional account update after recording its audit event. Finally, refresh-token persistence had no version condition.

Three deterministic HTTP regression scenarios reproduced these boundaries using the real Express routes and JWT validation, with model persistence mocked to inject revocation at precise await boundaries. All three incorrectly returned HTTP 200 before the fix.

## Changes

- Authentication middleware passes the verified account session version to the MFA route.
- MFA setup, activation, disabling and token persistence condition writes on account activity and the original session version. Disabling also binds to the verified authenticator secret.
- Final account reads must match the expected version; activation/disabling account for their own version increment. Concurrent changes return HTTP 409 with no token.
- OTP/recovery consumption also binds to the account activity, version and authenticator secret, retaining atomic single-use behavior.
- Existing optional MFA enrollment and account behavior remain compatible.

## Verification

Command from `backend/`:

```text
node --test tests/securityExpert.test.js tests/production.test.js tests/features.test.js
```

Result: **21 passed, 0 failed**. The new file contains five route integration tests covering the three revocation boundaries, successful verification/disabling and OTP replay rejection, and successful enrollment with old-session revocation.

Limit: these focused tests use deterministic persistence fakes and real HTTP/JWT/TOTP/encryption; they do not establish MongoDB deployment readiness or constitute a full independent penetration test. The existing live feature suite exercises enrollment and replay behavior against MongoDB and was not run as part of this scoped task.
