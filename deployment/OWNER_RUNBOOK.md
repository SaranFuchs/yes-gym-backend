# Yes Gym owner runbook — 0.6.0 release candidate

Read the normative [deployment guide](../docs/spec-v1.1/DEPLOYMENT.md) and [release evidence](../RELEASE_REPORT.md). No real Vercel, Atlas, SMTP or production accounts have been configured by this project checkpoint. Do not set `PRODUCTION_RELEASE_APPROVED=true` until the acceptance and approval checklist below is complete. No paid services or unrestricted network changes are preapproved.

## Local verification and sample account

From the backend repo, on Node 22 LTS:

```sh
npm ci
docker compose -f compose.test.yml up -d --wait
npm run test:setup
npm run test:db:init
YESGYM_RUN_INTEGRATION=true npm run test:integration
npm run lint && npm test && npm run api:check && npm run build
```

Expected MongoDB result: **17 tests, 7 suites**, using only synthetic identities and one random quarantine restore database. No test writes to production or the owner's sample identity. From the frontend repo run `npm ci && npm run lint && npm test && npm run build`. Run the existing sample fixture commands from backend README if needed; repeated create preserves your existing sample account. The sample login is the normal local URL `http://localhost:5173/login` with the email and private credential handoff previously generated on your Mac. Do not share that credential.

Start backend with `npm run test:dev`, frontend with `npm run dev` in separate terminals. For PWA testing, use frontend `npm run build && npm run preview` instead (the worker is only generated/registered in a built app). Stop any existing frontend on port 5173 before preview. Run `npm run smoke -- --origin http://localhost:5173 --environment test` from backend once both are running.

### Browser acceptance (U01–U07, M13)

Playwright is pinned in the frontend lockfile. On a fresh checkout, in the frontend repo run `npm ci` and `npx playwright install chromium firefox webkit`. The current Mac has all three browser executables installed. Then stop both local servers (runner launches its own), and in backend run `npm run test:e2e`. It creates a random disposable sample identity, starts localhost servers, runs Chromium/Firefox/WebKit/mobile emulation, captures only synthetic post-login screenshots at the listed widths, tests read-only gym selections/graphs/export/PWA/offline/logout, and removes the disposable fixture in finally. No owner sample credentials are used. The suite is not a substitute for the entire manual test matrix.

Manually test Safari and Brave on iPhone and MacBook: onboarding, select each gym, start any day, edit actual sets, switch gyms and resume independent drafts, offline/reconnect, archive/restore, corrections, progress point selection and imperial units, nutrition incomplete/complete and tracking deletion, CSV and logout; check UI/keyboard/focus/text zoom at all specified sizes. Use disposable test accounts for destructive tests. Check Home Screen installation only where browser supports it. Browser capability, physical device, accessibility and performance numbers are **not yet verified**.

### Automated performance (U07)

In the backend repo, with the normal isolated Docker test replica running and initialized:

```sh
npm run build && npm run test:performance
```

This starts an optimized standalone backend on loopback port 3011, seeds ten randomly named synthetic sample users with about three years of history across three gyms each, checks the indexed first history page, measures cold readiness, concurrent login and warm dashboard/history/graph reads plus nutrition writes, validates pagination and prints per-operation p95. It fails the warm API target if p95 is 2 seconds or higher. Cleanup removes only the generated tagged identities; it never changes the owner's sample account. The benchmark also runs in backend CI. Record its output and the browser usable-page timings; local loopback/CI timing is not evidence of deployed broadband response times, physical-device performance or a complete database query-count audit. Do not run load tests on production free tier.

## Isolated staging on Vercel (owner)

1. Create two **test** Vercel projects from the paired repos and a dedicated test Atlas database and least-privilege credential. Set Node 22, use lockfiles. Backend requires `APP_ENV=test`, `MONGODB_DB=yesgym_test`, exact test frontend HTTPS origin and unique secrets. Test email is a no-delivery synthetic adapter for `@example.test`; it never sends a real email. The sample CLI verifies normal login without using real email.
2. Copy backend `.env.example` to an ignored `.env.owner.local` (mode 600), enter only test values, run `npm run db:init -- --environment test`. Confirm the database environment marker is ready. Do not seed production.
3. Set backend's canonical test frontend `APP_ORIGIN` once the actual URL is known. Configure matching frontend API rewrite in frontend repo: `npm run configure:vercel -- --backend https://YOUR-ACTUAL-TEST-BACKEND.vercel.app --environment test`. Replace placeholder with exact approved backend origin; the generator refuses overwrite. Review generated `vercel.json` and commit it to the test deployment branch with `git add -f vercel.json`; don't use this config in the production branch. The build script refuses preview deployments. Use separate projects/branches, isolated environment variables and no test-to-prod rewrites. Validate actual static asset/rewrite behavior with smoke and real browsers.
4. Create the test-only sample with the existing guarded command, using the actual isolated test host designation and a dedicated synthetic email. Read the handoff privately on your Mac; sign in at the actual test frontend URL. Verify three gyms and fixed 3/4/2-day plans with the UI. Do not send the password to chat. The owner has already verified local sample login; cloud staging is not provisioned.
5. Backend `npm run smoke -- --origin https://YOUR-ACTUAL-TEST-FRONTEND.vercel.app --environment test` checks health, public shell, unauthorized private route, manifest and worker without credentials or private reads.

## Production owner gates

- Approve Vercel Hobby/Atlas Free and **explicitly decide** the Atlas dynamic outbound IP tradeoff before adding any broad ingress. No network rules have been changed by the agent. Use dedicated project/least privilege/strong unique secret/TLS; don't share dev/test/prod credentials. Recheck current provider terms and quotas at deployment.
- Set up your dedicated Gmail account and app password (not ordinary Gmail password). Test real delivery from deployed backend only with authorized recipients; verify one-use registration/reset/change-email and inbox/spam. If unavailable, stop and decide on a supported alternative. Never paste secrets into chat.
- Confirm actual production frontend and backend URLs and exact `APP_ORIGIN`. Use separate isolated staging and production projects; keep production preview builds blocked. Review privacy notice and minor policy; leave minors disabled unless expressly approved.
- Complete local integration, browser and device checks, both CI checks, dependency audit, encrypted backup/restore and portability validation. Only after these and your release authorization set backend `APP_ENV=production`, `MONGODB_DB=yesgym_prod`, `PRODUCTION_RELEASE_APPROVED=true` and configure the exact production values as private Vercel variables. Default remains false; a preview backend fails closed. Initialize production once with approved local owner config and `npm run db:init -- --environment production` (explicit typed confirmation). No seed sample/fixtures in production.
- Generate separate frontend rewrite for actual production backend using `npm run configure:vercel -- --backend https://YOUR-ACTUAL-PRODUCTION-BACKEND.vercel.app --environment production`, review config before committing; run public smoke and verify real cookie/CSRF/registration/SMTP/deletion on approved synthetic test identities. Do not create an admin application role.
- Record actual URLs, evidence, approval and known limitations in RELEASE_REPORT.md. Owner must authorize production deployment; no agent deployment performed.

## Encrypted backup and restore

Prerequisites: install supported MongoDB Database Tools (`mongodump`, `mongorestore`) and `age` from their official distributions. Check each version; neither toolset was installed in the execution environment. Create an owner-controlled age key with `age-keygen -o /PRIVATE/PATH/identity.txt`, set mode 600 and retain the public `age1...` recipient separately; keep private key outside the repo and backup directory, securely backed up. Never put database URI or key contents in command history. Create backup directory outside the entire Yes Gym project at mode 700; do not use public/cloud-shared storage. The CLI puts only a short-lived mode-600 MongoDB tool config in private temp storage and removes it; URI is not passed through command-line arguments. Data streams directly into age; no plaintext archive.

1. With owner authorization, enable maintenance mode on intended backend and all owner CLI configs. Confirm health reports `maintenance:true`, public/private mutations are paused, stop other DB writers, invite and cleanup jobs, wait for in-flight transactions to drain. This is a manual consistency window, not a claim of distributed snapshot isolation. Never start a dump if writers aren't stopped.
2. `npm run backup:create -- --environment production --output /PRIVATE/BACKUPS --recipient AGE_PUBLIC_RECIPIENT` (use `test` only on a dedicated synthetic source for dry run). The tool asks for MAINTENANCE confirmation, checks marked replica set, streams encrypted archive and private manifest with count, release and encrypted checksum. Check success, then disable maintenance in all intended services; always restore normal service even after failure. Keep archives no more than 30 days; do not remove manual unrelated files.
3. `npm run backup:verify -- --file /PRIVATE/BACKUPS/ARCHIVE.archive.age --identity /PRIVATE/PATH/identity.txt` checks ciphertext checksum, authenticated age decryption and gzip integrity. It does **not** validate actual data restoration by itself.
4. Before every restore, pause the original source again, stop all writers and capture current opaque deletion decisions separately: `npm run backup:ledger -- --environment production --output /PRIVATE/BACKUPS --recipient AGE_PUBLIC_RECIPIENT`. Require recent matching ledger (within 24 hours and newer than archive). Record source provenance; public-key recipient encryption is not proof of sender identity, so use only owner-controlled archives/manifests/ledger from your known source. No restore is authorized if current deletion decisions are unavailable.
5. Start the dedicated local restore replica set: `docker compose -f compose.restore.yml up -d --wait`. This binds only localhost:27019; never expose it remotely. In ignored mode-600 `.env.restore.local` set `RESTORE_MONGODB_URI=mongodb://localhost:27019/yesgym_restore_test?replicaSet=yesgym-restore-rs&directConnection=true`. Restore is allowed only to a completely empty dedicated database. Do not use your ordinary test database.
6. `npm run backup:restore -- --file /PRIVATE/BACKUPS/ARCHIVE.archive.age --ledger /PRIVATE/BACKUPS/FRESH.ledger.age --identity /PRIVATE/PATH/identity.txt --environment restore-test`. Typed RESTORE required. Verifies encrypted archive/manifest/ledger, restores matching namespace only, compares durable collection counts and indexes, quarantines marker, reconciles account/gym/tracking deletion ledger, purges sessions/invites/pending registration/reset/email-change tokens/rate limits/idempotency/sample fixture markers, checks owner/gym relationships and clears stale active gym selections. No production promotion path exists. If interrupted, quarantine data is not normal app-readable and subsequent restore refuses nonempty target. Investigate discrepancies before a separate owner-authorized recovery. Only if you explicitly intend to clear this disposable restore volume, `docker compose -f compose.restore.yml down --volumes` destroys the isolated restored data, not the normal test DB.
7. `npm run backup:prune -- --output /PRIVATE/BACKUPS --retention-days 30` lists qualified managed archive/manifest pairs and requires typed PRUNE; separate encrypted ledger captures are retained and require manual owner review. Do not keep archives older than deletion-ledger protection (restore refuses >30 days). A downloaded CSV is not a full database backup. Account deletion cannot erase files manually exported by users.

### Repeatable synthetic encrypted roundtrip (D04)

On macOS, install the native tools if absent (`brew install age mongodb/brew/mongodb-database-tools`). Check `age --version`, `age-keygen --version`, `mongodump --version` and `mongorestore --version`. The backup CLI accepts native classic and hybrid age public recipients; age itself validates the key. On GitHub-hosted Linux, CI uses age from apt and the database tools from the same MongoDB image as the restore replica set, using host networking and a read-only private temporary config mount. CI checks the actual network path, replica-set name/primary and tool versions before the roundtrip.

Run in the backend repo:

```sh
docker compose -f compose.restore.yml up -d --wait
npm run test:backup-roundtrip
```

The harness requires **both** databases on the dedicated port-27019 restore replica set to be completely empty. It refuses preexisting data, creates a temporary private age identity, builds real indexes, checks actual encrypted MongoDB archive integrity and rejection of a corrupted ciphertext, restores into the quarantine database, verifies retained records plus deletion/credential reconciliation, and drops only databases bearing its unique run marker. It does not connect to the ordinary port-27018 test DB or Atlas. The same roundtrip has its own backend CI job. If a partial restore lacks its run marker, the script leaves it untouched for inspection. Never point it at owner data or delete an existing restore volume just to make the test pass.

On failure, retain the printed phase and sanitized diagnostic (tool name, exit status, allowlisted system/database error code or failure category). Raw stderr, database URIs, private key contents and assertion payloads are never printed. A failed restore with an unidentified partial database is deliberately not automatically deleted. The synthetic pass establishes isolated CLI roundtrip behavior, not actual Atlas support, production consistency windows or production recovery. The existing integration test checks reconciliation using a disposable random quarantine DB, not the dump/encryption tools.

## Protected local Compose self-hosting (development only)

The Dockerfiles build Next standalone Node and static Vite/Nginx. MongoDB uses an authenticated single-node private replica set and persistent data/keyfile volumes; no host DB port. The only published frontend port is loopback:5173. The local recipe is intentionally **not public production**; future Ubuntu deployment requires reviewed HTTPS/TLS termination, authenticated DB/backup network, firewall and production configuration.

Create ignored mode-600 `.env.compose.local` with unique `MONGO_ROOT_USER`, `MONGO_ROOT_PASSWORD`, `MONGO_APP_USER`, `MONGO_APP_PASSWORD` (do not reuse root credentials). Create ignored mode-600 `.env.container.local` from `.env.example`: dev database, `APP_ORIGIN=http://localhost:5173`, independent random CSRF/rate secrets and the app user's encoded Mongo URI `mongodb://APP_USER:ENCODED_APP_PASSWORD@mongo:27017/yesgym_dev?replicaSet=yesgym-local-rs&authSource=yesgym_dev`. Owner inserts real local secrets privately. Stop localhost Vite before binding the Compose frontend port.

```sh
docker compose --env-file .env.compose.local up -d --build --wait
npm run smoke -- --origin http://localhost:5173 --environment dev
docker compose --env-file .env.compose.local down
```

The DB init one-shot creates indexes without users. Root/app setup never silently rotates existing credentials. Down preserves volumes; no automatic `--volumes` against your app database. Verify container restart persistence using disposable dev data and actual SMTP only with owner consent. Container builds/run require Docker network and are unverified here.
