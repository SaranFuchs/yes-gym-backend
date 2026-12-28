# Yes Gym implementation checkpoint — 0.1.0

Status: **in progress; not production-ready**. This is the initial repository and account/security milestone, not the v1.1 product release. The exact specifications are in docs/spec-v1.1.

## Reference provenance

- Owner-provided FitTrack frontend clone: fb19139b9bf82871e3ddd7f657b2689e0bedb47d — reference global CSS, login panel/layout and responsive navigation (adapted for Yes Gym).
- Owner-provided FitTrack backend clone: bb633d41ecf58b7cdf8df3b6fcb0807ca0cc8a00 — reference stack, schema/service structure, validation and workout patterns inspected; no trainer or JWT routes copied.
- No original repository changes, demo accounts, database imports, repo dumps or credentials copied. Owner requested reuse of original project; no third-party license was identified in the cloned repository root.

## Implementation

| Area | Status |
|---|---|
| Phase 0 | Separate repositories, exact source IDs, reference style, locked packages and independent builds. Node 22 execution and deployment config remain outstanding. |
| Phase 1 | API response/error wrapper, bounded bodies, strict validation, environment/replica-set marker and indexes, origin and CSRF, opaque sessions, owner scoping, capability derivation, persistent fixed-window counters. DB tests outstanding. |
| Phase 2 | Initial local invite create/list/revoke, staged registration/atomic verification, Gmail adapter, password recovery, credential changes, device sessions, account settings and deletion for current account collections. Frontend public forms and settings wired to APIs. Integration, real email, age-transition CLI, export and full data deletion coverage outstanding. |
| Phases 3–10 | Profile/target rules, gym plans, draft sync, recording, progress, nutrition/weight, export, PWA, sample account, release and backup/restore not implemented. UI shows explicit incomplete states rather than invented data. |

## Evidence (28 December 2026, local execution)

- macOS Darwin; Node 26.8.2, npm 11.19.1. Node 22.x/npm 10.9.4 target matches declared package engine bounds, actual target-runtime check remains outstanding.
- Frontend: Vite 8.3.0; offline install passed; lint passed; build passed; 3 API/link unit tests passed.
- Backend: Next 16.3.5, Mongoose 9.10.1, Zod 4.6.5, bcrypt 6.0.0, Nodemailer 11.4.1; offline install passed; lint passed; build passed; 15 unit tests passed (configuration, capabilities, cookie/token/CSRF, input/zone boundaries, age gate, mock mail, HTTP denial without DB).
- User cached Nodemailer. Registry tarball integrity retained in lock; reinstall with npm ci --offline succeeded. No live email sent.
- Local invitation CLI refuses missing environment (exit 1).
- Docker Compose test file syntax validated. Integration command intentionally refused missing explicit test configuration; Docker daemon not running. No replica-set tests executed, no real account created.
- HTTP smoke: Next could not listen at loopback (sandbox EPERM). No actual browser, HTTP proxy, PWA, real device, live hosting or database check claimed.
- GitHub/npm DNS unresolved in agent shell. Registry cache workaround limited to cached dependencies. Dependency audit and latest maintained-version verification outstanding; backend reference ESLint 9 emits unsupported-version notice, to update after confirming compatibility. Git push must be confirmed from actual remote response.

## Requirement/test map and open gates

A01–A07/A12: implementation and integration tests drafted, not passed on real DB. A08/A11: owner-scoped session routes/counters implemented, cross-account and concurrency tests still needed. A09/A10/A14/A15/A17: partial pure unit coverage; endpoint/DB regression required. A13/A16/A18, P*, N*, B*, W*, G*, M*, SU*, U*, D*: not accepted. No acceptance case is marked fully passed solely on unit tests.

Conservative public fallback rate limiting uses one shared counter (no trusted client IP); login admission counts attempts, not solely failed logins. Provider-specific trusted IP, recovery timing review and delivery diagnostics tests remain required. Account deletion currently covers the schema introduced in this checkpoint; extend and test against all future data collections before release. No backup/restore implementation yet.

Production is intentionally blocked by configuration code until the complete release gates are satisfied. No Vercel/MongoDB Atlas settings, real invite, secrets or paid resources were changed.

## Next step

Start a disposable local Mongo replica set using the backend README. Run both repositories' tests, plus the guarded integration command in a normal terminal. Verify transaction/revocation/rate-limit behavior before advancing to profile and multi-gym recording. Do not send credential values in chat.

## Paired implementation commits

- Frontend implementation: d423ddb5b62c4177daaf6a2a64c1c59632706c3c
- Backend implementation: f3ffb00a1cc1b4bbcd37b482d0eec73194b95a67

Both initial commits created locally on main. Both attempted pushes returned exit 128: Could not resolve host: github.com. Owner can run git push -u origin main within each repository; no remote delivery has been verified.

## Checkpoint 0.2.0 — profile and gym plans (28 December 2026)

Owner reported that both initial GitHub pushes succeeded (local tracking branches confirmed). Owner started Docker Desktop, created the isolated MongoDB replica set, initialized yesgym_test, and ran the original integration suite: **2/2 passed**. Verified by owner-provided terminal output: competing invitation verification produces exactly one user; normal login, reset-token one-use behavior, credential revocation and account deletion passed. No real email was used. Mongoose warned that new:true is deprecated; changed to returnDocument:'after' in all updated source.

New work (not yet real-DB accepted):
- Profile suitability and age gate, initial weight measurement, manual/explicit maintenance review and target events, goal selection and target history, canonical metric values, tracking-history deletion for currently implemented collections. Candidate versions are bound to server-signed input state. A target-accept request includes optional cutSuitabilityConfirmed (transient, not persisted) so the server can independently verify the professional-confirmation gate.
- Exercise library, weighted/bodyweight/assisted types and conventions, stable IDs, idempotent creation, named gyms, chooser, archive/restore/delete for existing plan data, independent plan snapshots/cycles, shared exercise identity and one-time target copy. Dashboard displays the selected active gym. Workout sessions/drafts, actual cycle completion, histories/progress and export are not implemented and remain gated.
- React onboarding forms, profile and goal settings, library, gym cards and plan editor (including unit conversion). Recording, nutrition and bodyweight pages remain explicitly incomplete.
- Account deletion now includes the newly introduced owner-scoped models. Deletion must be extended again when future record and nutrition collections are added.
- Current UI loads the first 100 exercises/gyms; full pagination and browser/mobile visual acceptance remain outstanding. Owner age-transition CLI, sample account, draft-resume and workout/session lifecycle tests, and full deployment/SMTP acceptance remain outstanding.

**Checks:** On the available Node 26.8.2 runtime, frontend lint/build and 4 unit tests passed; backend lint/build and 21 unit tests passed. New profile/gym integration tests are present but not executed in agent due Docker socket/network sandbox restrictions. Owner must rerun npm run test:db:init to create the additive collection indexes (test data preserved), followed by YESGYM_RUN_INTEGRATION=true npm run test:integration. Do not interpret the earlier two passed account tests as evidence for the new profile/gym routes. No production release authorized.

## Checkpoint 0.3.0 — workout recording and history (28 December 2026)

**Prior gate:** Owner-provided terminal output at 0.2.0 shows both account and profile/gym suites passed (4/4 tests), and successful GitHub pushes of backend dfc704d and frontend 579c8fd to main. These are the accepted baseline, not evidence that the new workout changes have passed integration.

**Implemented:**
- WR-01–WR-07 / M06–M10: owner/gym-scoped single drafts, target/history snapshots and previous measured-set prefill, bounded actual sets and extras, optimistic version checks, explicit stale structure handling, idempotent transactional completion, distinct-day cycle credit, editable history and cycle correction. Adult-only progression indicators compare saved targets; minors receive neutral actual sets without these indicators.
- GYM-06: immediate deletion tombstone, inaccessible deleting state, bounded transactional child cleanup, owner-only operation status and guarded resume CLI. Account deletion now includes the added workout collections and deletion operations.
- Frontend: gym-specific recording/history, 750 ms idle autosave, explicit manual sync, short-lived owner/gym/draft-scoped pending edits in IndexedDB, conflict review, logout warning, historical save confirmation and archive read-only state.

**Evidence:** Backend lint, build and 27 unit tests passed; frontend lint, build and 6 unit tests passed on the available Node 26.8.2 runtime. Added three guarded real MongoDB integration tests covering independent drafts and prefill, version and idempotency, cycle closure/corrections, archived/stale snapshots, deletion/sibling isolation and minor indicator exclusion. The agent's attempt at test:db:init failed (generic database availability/configuration error); new replica-set integration tests have NOT run in the agent. Owner must run `npm run test:db:init && YESGYM_RUN_INTEGRATION=true npm run test:integration` against the existing local synthetic test DB (expected seven total tests).

**Open gates/limitations:** This is an implementation checkpoint, not full phase acceptance. Browser/E2E and physical-device testing, IndexedDB and conflict/reconnect/logout behavior in real browsers (including multiple browser tabs), blur-triggered sync, persistent completion retry across reload, full library/gym pagination, deletion interruption/backup reconciliation and end-to-end account deletion with new collections remain to be tested or completed. No progress charts/PRs, nutrition or weight logging UI, sample user, export/PWA or production deployment. Production configuration remains blocked. No third-party services or real accounts were provisioned.

Paired 0.3.0 implementation commits:
- Backend: 0472d18e54a0d4866bee20870f2b0a649eb074cf
- Frontend: 50babe0f994dd9995fdb3f5c389f6da814fa87b9

Both implementation commits were made locally on main. Agent push attempts returned exit 128 (Could not resolve host: github.com). Owner push is outstanding.

## Checkpoint 0.3.1 — test-only sample user (28 December 2026)

Owner reported that all 0.3.0 integration tests passed and that both checkpoint commits were pushed; both tracking branches were clean at the start of this checkpoint. This is owner-reported evidence, not a new tool-run transcript.

**Implementation (Phase 5A / GYM-08):** owner-only test fixture create/reset/remove scripts, exact fixed 29-slot Gym 1 with 28 distinct exercise identities, deterministic independent randomized Gym 2 (four days) and Gym 3 (two days) using shared library identities. The original fixture definition is immutable and stored separately in the test DB only. Profile, target confirmation, library and gym setup reuse normal validated services in one transaction. Create is guarded by unique fixture and email constraints, reset uses the opaque fixture/owner identity and operation version, and removal is restricted to that identity; destructive commands require typed confirmation. Credentials are random, hashed in the account, delivered through owner-only ignored local files. No HTTP seed route, actual email, production seed, or special role. Reset revokes old sessions and creates fresh gym/day/slot IDs with the original plan values.

**Evidence:** backend lint/build and 30 unit tests passed. New unit tests independently read the supplied normative Markdown and compare all fixed plan positions, names, equipment conventions, targets and notes, verify randomized plan constraints/independent seeds and refuse mismatched environments. Added three guarded replica-set integration tests for SU-01–15 (normal login, concurrency, all three gyms, profile/setup, draft isolation, repeated creation, correction/reset/removal/collision/cancellation) and SU-16 (service-level guard). Agent attempt at test database initialization returned generic database/configuration availability error, so these integration tests have not run here. Expected total is 10 integration tests upon owner run. Frontend code is unchanged; normal sign-in and gym chooser are reused.

**Outstanding:** Real DB and owner browser checks, progress/PR analytics (phase 7), test URL handover outside localhost (owner configures hosting), device acceptance, remaining features and production gate. No actual owner sample account was created in this execution; use README test commands after integration passes. The initial profile is fictional test data, not personalized fitness or nutrition advice.

## Checkpoint 0.4.0 — nutrition and bodyweight logging (28 December 2026)

**Prior gate:** Owner-provided terminal transcript verifies all 10 integration tests (4 files) passed at 0.3.1. Backend commit 460014f and frontend commit 7478384 were pushed successfully. The owner created the isolated sample account, safely received the local credential handoff, and verified normal login; the temporary verification session was removed. No owner sample credentials or data were accessed by the agent.

**Implementation (Phase 6, NUT-01–06 / BW-01–04 / PROF-05):** eligible-adult-only food entry CRUD, dated daily totals, historical targets, independent saved templates and entry copies, idempotency and transactional completion invalidation on mutations/moves; explicit complete/unmark with day revision; bodyweight CRUD with dated unique records, duplicate confirmation and versioned replacement (including move), latest-by-date selection, optional maintenance preview after a changed latest measurement, stale estimate and target safety review, and unit-preserving edits. Tracking deletion and account deletion include new collections; sample reset purges nutrition logs/templates. Frontend uses existing authenticated layout and no automatic dieting recommendations or invented missing totals. Removed development placeholders for these two routes. Added test:dev launcher to load the isolated local test config without passing unsupported --env-file into Next child NODE_OPTIONS.

**Evidence:** Backend lint/build + 34 unit tests, frontend lint/build + 9 unit tests passed using available Node 26.8.2/npm 11.19.1. No new dependencies; locks unchanged except checkpoint versions. Added three guarded MongoDB integration cases (N01–03/N05/P03/P05/B01–02) and extended the sample fixture acceptance suite with tracking reset. New integration cases have NOT run in agent: docker compose -f compose.test.yml up -d --wait returned "permission denied while trying to connect to the docker API at unix:///Users/saranfuchs/.docker/run/docker.sock"; npm run test:setup preserved the existing isolated config; npm run test:db:init returned "Operation failed. Check environment, configuration, confirmation and database availability." Independent TCP probe to 127.0.0.1:27018 returned EPERM. Sandbox approval is unavailable. npm run test:dev and frontend npm run dev both failed to bind localhost with listen EPERM. Owner must run npm run test:db:init && YESGYM_RUN_INTEGRATION=true npm run test:integration in the backend terminal (expected 5 files / 13 tests). Integration guards require the local marked yesgym_test database and synthetic scoped account IDs; no production or owner sample data writes attempted.

**Open gates:** No interactive browser/physical-device/E2E visual inspection, real-DB integration of new routes, or deployment check claimed. Complete/incomplete calorie analytics, aligned bodyweight/calorie graphs, exercise progress/PRs, dashboard nutrition summary, CSV export and remaining release requirements are Phase 7+. No automated dietary adjustment, prediction, or target change based on graphs. Production remains blocked.

Paired implementation commits: backend 1a346ad4aaa72bff3ea6ef3453c61951833e8ad4; frontend 9c5da77e8735e43d0757c90ddad4d9ae25e857d9. Authorized git push -u origin main attempted in both repos, each failed exit 128: Could not resolve host: github.com. Commits are saved locally.

## Checkpoint 0.5.0 — progress, dashboard and private export (28 December 2026)

**Prior gate:** Owner's terminal transcript verifies all 13 real MongoDB integration tests passed (5 files) at 0.4.0. Docker replica set was healthy and `yesgym_test` initialized; both Git pushes succeeded (backend 66da4ec, frontend 614e0ea). Existing owner sample credentials and records were not accessed.

**Implementation (Phase 7, BW-05 / PR-01–05 / DASH-01 / DATA-02):**
- Server-authoritative 7/30/90/365-day and all-time exercise analytics, strictly scoped to the owner, gym and library exercise identity. Positive-rep measured sets, original load convention, paired-dumbbell multiplier, bounded Epley estimate, minimum assistance, separate all-time records, deterministic tie resolution and read-only archived gyms. Record details link to actual saved sessions; minor views and exports omit adult-only metrics and progression status.
- Shared calendar range for bodyweight and intake charts, six-day pre-range readings, no invented weight/intake, sample counts, true calendar spacing, complete-only intake average, explicit incomplete/missing logs and step-line accepted/selected historical targets with source dates. Long all-time history emits sparse points with explicit gaps. Dashboard shows only last active gym, cycle/completed count/suggested day and permitted today's nutrition summary, no bodyweight.
- Private ZIP export for current owner's permitted records, scoped active/archived gym sessions, linked canonical CSVs, UTF-8/RFC 4180 escaping and neutralized formula-control text; minor only gets the three workout files, restricted adult own prior data permitted. Bounded 32 MiB CSV payload, cursor batches, no silent truncation, no public persistence and no credential export.
- Annotated implemented API inventory, frontend same-origin no-store export downloader, exercise details and progress routes, shared range control and per-point accessible data tables. **Implementation deviation:** specification names Recharts; it was not in the npm cache and registry lookup failed with `getaddrinfo ENOTFOUND registry.npmjs.org`. Used responsive native SVG, ResizeObserver, date-aware geometry and point/table selection instead of introducing an unavailable dependency. No new dependencies or schema change; verify chart rendering and interaction in Phase 8, including branded Safari/Brave devices.

**Tests/mapping:** Backend 42 unit tests (7 files), frontend 13 unit tests, both lint and optimized build passed with Node 26.8.2/npm 11.19.1; Node 22 LTS verification outstanding. Independently validated synthetic multi-file ZIP using system `unzip -t`, no errors. New unit coverage: range and six-day prehistory, gap/zero/complete-day semantics, target steps and clearing, Epley/paired load/assisted/bodyweight/zero-rep/earliest tie, minor omission, CSV controls and ZIP CRC/central directory/limit; frontend chronological calendar axis, path gaps/steps and expired export session. Added 3 guarded real-DB integration cases for G01–G05/B05/M08–M12/DASH-01 and augmented sample-run acceptance with empty per-gym progress/initial weight/missing intake. Owner run required for 6 suites / 16 tests. Existing prior integration transcript is not evidence that new cases passed.

**Blocked checks:** `docker compose -f compose.test.yml up -d --wait` returned `permission denied while trying to connect to the docker API at unix:///Users/saranfuchs/.docker/run/docker.sock`. `npm run test:setup` preserved ignored isolated configuration. `npm run test:db:init` returned `Operation failed. Check environment, configuration, confirmation and database availability.` Separate `YESGYM_RUN_INTEGRATION=true npm run test:integration` attempted; all 6 suites failed at DB connection setup with `Service temporarily unavailable. Please try again.`, all 16 tests skipped, no fixture test bodies ran. `npm run test:dev` and frontend `npm run dev -- --host localhost` both failed with `listen EPERM: operation not permitted ::1:3000` and `::1:5173` respectively. Sandbox approval unavailable; real HTTP/browser E2E and physical visual checks not claimed. Owner must repeat guarded DB init and integration in their normal terminal. No production data accessed; no sample data changes.

**Next gate:** Phase 8 responsive UX/PWA/accessible form and chart inspection follows successful real-Mongo integration. Remaining production acceptance, deployment, backup/restore, CI/dependency audit, SMTP and actual devices are not yet complete. Do not deploy this checkpoint as production.

Paired implementation commits: backend f2b4bab94b883a8a3ecb7a65fe65e07add313080; frontend e790ddc464f541d1c40b4e6a8db8d6f3d6823b5e. Both authorized pushes using `GIT_TERMINAL_PROMPT=0 git push -u origin main` failed exit 128, `Could not resolve host: github.com`. Changes committed locally; the owner normal terminal has previously resolved GitHub and is needed for these pushes.
