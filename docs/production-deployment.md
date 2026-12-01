# Shared HTTPS deployment (prepared, not published)

No server or domain has been chosen. This package does not expose your current local installation or migrate its database.

See [the security and usability readiness report](launch-readiness.md) for verified fixes, dependency audit scope and remaining release gates. Run `node deploy/production/check-readiness.cjs` after setting the real domain and administrator email; it reports blockers without printing credentials.

## Prepare locally

Run `./prepare-production.ps1` from PowerShell in the project folder. It creates an ignored `.env.production` with separate random production passwords and encryption keys, then validates the Compose configuration without starting services. It preserves an existing environment file.

The default `easp.example.invalid` and `admin@example.invalid` are placeholders. Before deployment, edit only `EASP_DOMAIN` and `INITIAL_ADMIN_EMAIL` to your real domain and administrator email. Keep every secret private. Never commit the environment file or copy its contents into chat.

## When a server and domain are available

1. Install Docker Engine with Compose on the server. Copy this repository, the private `.env.production`, and prepared `.gateway-runtime/arabic-ner` model assets using a secure transfer. Review image versions and scan built images before deployment. `OLLAMA_IMAGE` is pinned to a registry digest; pinning ensures repeatability and does not replace an image vulnerability scan.
2. Point your domain's DNS records to that server. Permit inbound TCP 80 and 443. Caddy automatically obtains and renews HTTPS certificates when the domain and network prerequisites are satisfied ([Caddy documentation](https://caddyserver.com/docs/automatic-https)). The database, inspection API and Ollama have no published ports.
3. Validate: `docker compose --env-file .env.production -f compose.production.yml config --quiet`.
   Also run `node deploy/production/check-readiness.cjs`. The production API uses `easp_app`, limited to `readWrite` on `easp_production`, with a separate generated database password. The init script creates this account only on a fresh database volume. For an existing production volume, provision that account through an authorized database administration session before switching the API credentials; do not delete the volume to run initialization again.
4. Build and start: `docker compose --env-file .env.production -f compose.production.yml up -d --build`.
5. Download the configured local AI model inside the production stack: `docker compose --env-file .env.production -f compose.production.yml exec ollama ollama pull qwen3.5:0.8b`.
6. Open `https://YOUR-DOMAIN`. Sign in with `INITIAL_ADMIN_EMAIL` and the generated `INITIAL_ADMIN_PASSWORD` from your private file. Production creates one administrator and baseline policies; public registration and demonstration accounts are disabled.
7. Use **Team settings** to issue expiring invitations for employees and analysts. Share each link privately. A link can be claimed once; administrators can revoke unused invitations. Administrator roles cannot be requested through invitations.
8. Test a clean prompt, synthetic personal data, a synthetic credential, an OCR upload, policy simulation, activity alerts and the browser extension before inviting real users. Watch service health and size the server based on measured scanner/model memory and concurrency.
9. Enable administrator MFA, rehearse an encrypted backup restore, verify session logout/replay rejection, and check browser CSP/HSTS and iframe blocking through the deployed HTTPS origin. The default production inspection profile supports text/documents; optional similarity and full voice runtimes require separate deployment validation.

Production builds hide demo account selectors and the Graduation demo navigation by default. `VITE_ENABLE_DEMO_ACCOUNTS=true` is an explicit development/demo build option; leave it unset for a real launch. The CSP deliberately permits only application scripts from the same origin; legacy demo HTML with inline scripts is not a production workflow.

## Backup and recovery

With the production stack running, execute `node deploy/production/backup.cjs backup`. It streams only `easp_production` from MongoDB into an AES-256-GCM encrypted archive in ignored `backups/`. The `BACKUP_KEY` is independent of the application encryption key. Store it separately from archives; losing it prevents recovery. Keep `ENCRYPTION_SECRET_KEY` too, because token mappings remain encrypted inside the database backup.

Test recovery into a fresh isolated database:

`node deploy/production/backup.cjs restore backups/ARCHIVE.easpbak easp_restore_verification`

Authentication of the complete backup succeeds before restoration starts. The tool refuses the live database and a restore database containing collections. A local synthetic backup/restore and tamper-rejection rehearsal passed; repeat this with the real deployed database before relying on recovery. Verify users, policies and audit-chain integrity before planning a live migration. No automatic overwrite or `--drop` is performed.

Activity/token expiry settings apply to newly created records. MongoDB TTL cleanup is asynchronous. Incidents and audit records are retained independently; archives retain their contents until you delete them. Apply a separate backup retention schedule suitable for your project. Backups are manual; there is no scheduled backup job yet.

## Browser protection scope

The extension needs a user-approved gateway origin and explicit permission before destination blocking is enabled. It synchronizes administrator destination settings while signed in. Protected selected-text submission and direct-destination blocking are separate features. Approved destinations are labels, not a complete allow-only internet firewall. Users can disable/remove the extension; enterprise enforcement would require managed browser policies.
