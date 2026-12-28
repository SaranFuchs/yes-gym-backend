# Yes Gym — backend

Private, self-managed gym/workout tracker. This repository is the Next.js Node API side of the paired Yes Gym project.

**Implementation milestone 0.3.0 — not a production release.** The owner reported four passing real MongoDB integration tests at 0.2.0. This milestone adds workout drafts, actual records, independent cycle completion, history corrections and resumable gym deletion; three new integration tests require an owner-terminal run. Production remains deliberately blocked. No demo data, trainer roles, or old database migrations exist in this repository.

The normative requirements package is copied unmodified at [docs/spec-v1.1/README.md](docs/spec-v1.1/README.md). See [RELEASE_REPORT.md](RELEASE_REPORT.md) for test evidence and unresolved gates.

## Local development

Use Node 22 LTS (22.12 or later within 22.x) and npm 10. The package lock pins all dependencies; the initial implementation used the locally cached reference packages and Node 26.8.2 for test/build because Node 22 was not installed in the execution environment.

1. `npm ci` (the initial setup worked from cached packages with `npm ci --offline --no-audit --no-fund`).
2. Make an ignored `.env.local` from `.env.example`. Fill in a dedicated **development** replica-set URI/database, canonical frontend origin and two different random server secrets. Use an approved secret destination or local password manager. Do not paste them into chat or Git. A dedicated Gmail app password is required for actual registration and recovery emails.
3. `npm run db:init -- --environment dev` creates indexes and an environment marker; it refuses an unmarked nonempty database.
4. `npm run dev` (port 3000). Start the sibling frontend on port 5173. API: `/api/v1/health` is ready only with explicit correct environment and initialized transaction-capable DB.
5. `npm run invite:create -- --environment dev` prints a private single-use URL. For ordinary development no minor invitations are allowed. Email verification must be completed through the normal link. `npm run invite:list -- --environment dev`; `npm run invite:revoke -- --environment dev --id INVITE_ID`.

Owner tools use the ignored `.env.owner.local` if present (chmod 600). They're local-only; no public invitation creation or owner role exists.

## Disposable test database

Install/start Docker Desktop on the Mac before running the following commands. The test-only MongoDB replica set is bound to localhost port 27018, stores **synthetic data only**, and is not authenticated or suitable for remote/production use. Do not point it at your development or production DB.

```bash
docker compose -f compose.test.yml up -d --wait
npm run test:setup
npm run test:db:init
YESGYM_RUN_INTEGRATION=true npm run test:integration
```

After changing the schema, rerun npm run test:db:init before the integration suite. The setup command creates a random secret configuration file with mode 600 only if absent. Integration tests refuse non-local/unmarked/non-test databases. Their SMTP sender is injected and never sends real email. They clean up only the synthetic records they create.

`docker compose -f compose.test.yml down` stops the isolated database without deleting its volume. Do not delete the volume unless you intend to remove all synthetic test data.

## Resume confirmed gym deletions

A confirmed deletion immediately removes the gym from accessible views. Cleanup runs in batches of up to 100 child documents with owner and gym predicates. The pending operation remains visible until the gym is purged. In the existing test-only environment, if a confirmed operation remains pending, run:

```bash
node --env-file=.env.integration.local scripts/resume-gym-deletions.js --environment test
```

For a configured owner-local environment use `npm run gyms:resume-deletions -- --environment dev` (match the configured environment exactly). The command resumes only previously confirmed operations; it does not initiate deletions.

## Checks

```bash
npm run lint
npm test
npm run build
```

The implemented endpoint inventory is in [docs/implemented-api.json](docs/implemented-api.json). Authenticated mutations need `X-CSRF-Token`, exact configured Origin and a JSON body. The frontend obtains CSRF through the session endpoint and retains it in memory only.

## Deployment

Do not deploy this milestone to a real production database or make real invitations. See the complete v1.1 deployment guide for owner decisions. Production, backup/restore, device tests, SMTP verification, sample account, real-DB workout recording/history integration, progress graphs, nutrition/bodyweight logging, and remaining test cases are outstanding.
