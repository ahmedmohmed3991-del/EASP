# Team development design — 2026-11-09

User requirements: independent frontend/backend/DLP/voice ownership; understand existing functions; small distributable source; easy startup without copying 20–30 GB.

Chosen default: native source-based lite environment (Node, Python, local MongoDB), private development database, real app and regex DLP, explicitly labeled fixed LLM provider. Real voice/NER/training remains on the existing integration machine. Docker is not required because the local Docker daemon is unavailable and adds installation weight. A shared remote host remains an optional future deployment, not assumed available.

Source distribution contains active code and tests, small metadata and team documentation. No history, dependency folders, weights, user databases, secret env files, runtime caches or personal backups. The package manifest records omitted files and sizes. No automatic GitHub publishing.

Changes are additive under team/ plus three Windows wrappers, ignore entries and a development-only UI notice. Existing native/production launchers retain their behavior. Team ports: 3090/5090/8090/11445. Database: nuvora_team_dev. Credentials generated locally. Services bind loopback.

Acceptance: fresh lite Python installation; backend and frontend source checks; DLP checks; live login/chat/credential-block smoke against isolated team database; export audited by member list and size. Browser visual review and real voice/NER evaluation are separate evidence, never inferred from HTTP smoke.
