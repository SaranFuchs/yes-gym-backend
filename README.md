# Yes Gym — backend

Private, self-managed gym/workout tracker. This repository is the Next.js Node API side of the paired Yes Gym project.

**Implementation milestone 0.6.0 — release candidate, not production-approved.** The owner confirmed all 16 MongoDB integration tests passed at 0.5.0 and both repos were pushed. Phase 8/9 adds installable public-only PWA shell, release CI, API request schema inventory, browser acceptance scaffolding, authenticated local Compose, Vercel configuration instructions and encrypted backup/quarantined restore operations. The new integration suite expects 17 tests. The release acceptance tooling now includes guarded browser, ten-user performance and actual encrypted backup roundtrip runners. Complete the [owner runbook](deployment/OWNER_RUNBOOK.md) before production authorization.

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

## Create the sample user (test only)

First start Docker Desktop and run the disposable test setup above. After updating this checkpoint, run:

```bash
npm run test:db:init && YESGYM_RUN_INTEGRATION=true npm run test:integration
```

The integration suite uses disposable, randomly named accounts, not the owner's sample. The expected checkpoint total is 17 tests. When the tests pass, create the owner sample account from the backend folder:

```bash
SAMPLE_USER_EMAIL=sample-user@example.test SAMPLE_TEST_MONGODB_HOST=localhost:27018 \
node --env-file=.env.integration.local scripts/sample-user.js create --environment test
```

This uses the test replica set and test database marker. The fixed Gym 1 has 29 slots using 28 distinct library exercises; Gym 2 has four days and Gym 3 has two. All histories start empty except the single initial onboarding weigh-in. The account has no special role, and it consumes no invitation or real email. The command verifies normal login and prints only the login email, URL and path to a private credential handoff file. Read the generated password **locally** from that owner-only file under the ignored `.sample-user-credentials/` directory, save it in your password manager and delete the file when stored. Never paste it into chat or commit it. Re-running create does not change the account or rotate its password.

Start the backend using the test configuration (not a development/production database):

```bash
npm run test:dev
```

In another terminal, from the sibling frontend folder, run `npm run dev`. Open [http://localhost:5173/login](http://localhost:5173/login), sign in normally with your private sample password and use the Workout tab to select any of the three gyms. If you already changed the sample email through settings, the create command reports the current login.

For other explicitly configured test installations, set `APP_ENV=test`, `MONGODB_DB=yesgym_test`, an explicit test database URI/marker, `SAMPLE_TEST_MONGODB_HOST` matching the URI host (including port if specified), and `SAMPLE_USER_EMAIL` in the ignored owner-local environment. Use the commands:

```bash
npm run seed:sample-user -- --environment test
npm run seed:sample-user:reset -- --environment test
npm run seed:sample-user:remove -- --environment test
```

For the existing local Docker configuration, use the first direct Node command with `reset` or `remove` in place of `create`. Both require an interactive typed confirmation (`RESET` or `REMOVE`). Reset revokes existing sessions, discards the sample's activity, restores the initial values and its immutable stored plans, and generates a fresh password. Removal deletes only the marked sample account and fixture, keeping opaque deletion ledger evidence for restore reconciliation. Neither command uses email alone as authority. Do not run reset/remove against your handover account except when you intend to lose its changes. Run destructive acceptance tests using disposable fixture identities. No sample command can target development or production.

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

## Analytics and data export

Authenticated endpoints `GET /me/progress/bodyweight`, `GET /me/progress/calories`, and `GET /me/gyms/:gymId/progress/exercises/:id` (under `/api/v1`) accept `range=7d|30d|90d|1y|all`, default 30d. The tracking graphs use the same calendar bounds; all-time sparse histories preserve explicit gaps. Exercise points and records never mix gyms; records are recalculated from current saved sessions. Minors receive only applicable neutral metrics. Dashboard does not expose bodyweight.

`GET /api/v1/me/export` returns a private, no-store ZIP with linked CSV tables in canonical units. It includes archived gyms and excludes deleting gyms, drafts, credentials and other users. A bounded 32 MiB CSV content limit prevents runaway server memory; larger exports return a clear 413 error, rather than silently truncating data. Read-only records are assembled in cursor batches in a transaction; no archive persists on the server. A minor receives workout CSVs only; a restricted adult may export previously collected adult data. No new dependencies or database schema migration.

## Deployment, PWA and owner operations

Follow [deployment/OWNER_RUNBOOK.md](deployment/OWNER_RUNBOOK.md) for PWA/browser acceptance, separate Vercel test and production projects, test sample handoff, manual encrypted backup/verify/restore/prune, local self-hosting, owner security gates and the remaining checks. Actual SMTP, production infrastructure, physical device tests, live restore and portability validation are not yet verified. Production remains opt-in and is not approved.
