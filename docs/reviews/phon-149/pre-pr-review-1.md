# Pre-PR review: phon#149 run the server's tests on four workers in CI

**Branch:** `phon-149-server-workers` vs `origin/main` (merge-base `d5ddf7a`, `Merge pull request #148 from nick-vogel/phon-89-push-token-log`)
**Reviewed at:** HEAD `f6f3fe5` (`phon#149 run the server's tests on four workers in CI`) + 0 files with uncommitted changes, 1 file total, +6 / −4
**Reviewed against:** `nick-vogel/phon#149` ("CI wins: a pull request's checks finish in half the time"), PR #150, `AGENTS.md`, `CLAUDE.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, `docs/adr/0001-one-church-registry.md`, `docs/investigations/phon-138/matrix-stall.md`, `README.md`, and the global rules in `~/.claude/rules/` and `~/.claude/docs/review/rules/`
**Date:** 2026-12-27
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass

## What was verified and how

| Check                                                                        | Method                                                                                                                                                                                                                                                              | Result                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Private terms (commits, tree, PR #150)                                       | `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`, and `gh pr view 150 --repo nick-vogel/phon --json title,body --jq '"\(.title)\n\n\(.body)"' \| pnpm check:private --stdin`                                                                    | exit 0 on all three                                                                                                                                                                                                                                                                                                                                                            |
| Lint                                                                         | `pnpm lint` (`biome check .`)                                                                                                                                                                                                                                       | exit 0, 409 files checked (1 pre-existing warning in untouched `docs/reviews/phon-68/repro/a1-group-type-hold-wiped.test.ts:155:69`)                                                                                                                                                                                                                                           |
| Typecheck                                                                    | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                                                                                                                              | pass across all 3 workspace packages (`@phon/api-types`, `@phon/app`, `@phon/server`)                                                                                                                                                                                                                                                                                          |
| Root script tests                                                            | `pnpm test:scripts`                                                                                                                                                                                                                                                 | pass: 12 files, 173 / 173 tests (50.11 s)                                                                                                                                                                                                                                                                                                                                      |
| App test suite                                                               | not run                                                                                                                                                                                                                                                             | branch touches only `apps/server/vitest.config.ts`; `@phon/app` typecheck ran via `pnpm typecheck` and GitHub Actions `App tests` is green on PR #150                                                                                                                                                                                                                          |
| Server test suite (local, `CI` unset, Node `v26.3.0`)                        | 3 full runs (`env -u CI pnpm --filter @phon/server test` + 2 JSON-instrumented `env -u CI pnpm --filter @phon/server exec vitest run`)                                                                                                                              | 3 / 3 pass: 46 Vitest files (952 / 952 tests) + 16 `node --test` tests; slowest non-wait / non-matrix test across instrumented runs was 1,124 ms                                                                                                                                                                                                                               |
| Worker count and storage isolation proof                                     | Process and `TMPDIR` sampler outside repo polling `ps -eo pid=,ppid=,comm=` every 50 ms and inspecting `miniflare-*` directories in `TMPDIR`; plus source inspection of `CloudflarePoolWorker.start` and `getProjectMiniflare` in `@cloudflare/vitest-plugin@1.8.1` | `CI` unset (4 files): `maxWorkerd = 1`, `mfDirCount = 1`; `CI=true` (46 files, shuffled): `maxWorkerd = 4`, `mfDirCount = 4` (one Miniflare runtime and one `miniflare-*` storage directory per worker)                                                                                                                                                                        |
| Server test suite (`CI=true`, 4 workers, Node `v26.3.0` and Node `v24.16.0`) | 14 full runs of `CI=true pnpm --filter @phon/server exec vitest run` (7 shuffled, 7 default order; 13 on Node `v26.3.0`, 1 on Node `v24.16.0` matching `.node-version`)                                                                                             | **5 / 14 runs failed** with `Error: Test timed out in 5000ms.` across 5 ordinary files (`email-sign-in.test.ts`, `birthdate-entry.test.ts`, `badge.test.ts`, `roster-sync.test.ts`, `small-group-sync.test.ts`), including 4 simultaneous worker timeouts in one default-order run; even passing runs showed 3 to 4 workers stalling together to 2.5 to 4.1 s on <100 ms tests |
| Recommended fix verification (`--testTimeout=30000`)                         | 3 consecutive runs of `CI=true pnpm --filter @phon/server exec vitest run --testTimeout=30000` with JSON per-test duration capture                                                                                                                                  | 3 / 3 pass (952 / 952 tests each, 0 failures); stalls up to 2.57 s cleared cleanly                                                                                                                                                                                                                                                                                             |
| GitHub Actions CI runs (`ubuntu-latest`, Node 24)                            | Inspected PR #150 (`52161586578`) and all 20 prior 4-worker `Server tests` attempts across `phon-149-*` runs (`52160206660`, `52159240333`, `52158910493`, `52158427510`, `52158023347`) via `gh api`                                                               | 21 / 21 `Server tests` attempts succeeded on `ubuntu-latest`; `52158910493` attempts 1 to 4 step durations were 26 s, 15 s, 19 s, 20 s (median 19.5 s, matching PR #150's table), and PR #150 run `52161586578` ran 46 files / 952 tests in 16.69 s (step 18 s)                                                                                                                |
| Durable Object WebSockets with `--isolate`                                   | Grounded against `developers.cloudflare.com/workers/testing/vitest-integration/known-issues/` (rung 3 web search) and executed `pnpm --filter @phon/server exec vitest run --isolate` on all 7 server WebSocket test files                                          | Cloudflare docs confirm `@cloudflare/vitest-plugin` supports per-file storage isolation with DO WebSockets (only legacy Vitest 3 did not); all 7 WebSocket test files passed with `--isolate` (7 / 7 files, 139 / 139 tests, 18.96 s), proving the touched comment at `apps/server/vitest.config.ts:33-34` is stale                                                            |
| Commit metadata and public-repo rules                                        | `git log -1 --format=fuller HEAD`, em-dash and home-path grep on added diff lines                                                                                                                                                                                   | GitHub noreply author/committer, zero em-dashes, zero home paths, clean tree                                                                                                                                                                                                                                                                                                   |
| Base checkout oracle (`$BASE` = `d5ddf7a`)                                   | Not run (`git worktree add` is disallowed for non-Claude reviewers; `env -u CI` exercises `$BASE`'s `maxWorkers: 1` behaviour directly)                                                                                                                             | `apps/server/vitest.config.ts` at `$BASE` verified via `git show d5ddf7a:apps/server/vitest.config.ts`                                                                                                                                                                                                                                                                         |
| Phase 4.5 tautology audit                                                    | `git diff --name-status d5ddf7a`                                                                                                                                                                                                                                    | Skipped: branch adds or modifies no test files                                                                                                                                                                                                                                                                                                                                 |

**Overall:** Running the server's tests on 4 Vitest workers in CI isolates each worker cleanly into its own Miniflare runtime and storage directory, keeps local runs at 1 worker, and cut the GitHub Actions `Server tests` step from 43 s to 19.5 s across 21 green Linux CI attempts. However, multiplying concurrent SQLite writers from 1 to 4 exposes Vitest's 5,000 ms default `testTimeout` to the multi-second Durable Object SQLite disk stalls already documented in `phon#138` (`docs/investigations/phon-138/matrix-stall.md`), causing 5 of 14 `CI=true` runs on macOS to fail with `Error: Test timed out in 5000ms.` across 5 ordinary test files (0 of 3 failed at `maxWorkers: 1`). Raise `testTimeout` to `30_000` when `process.env.CI` is set (matching `device-ownership.test.ts:363` and `LIMIT_TEST_TIMEOUT_MS`), and update the stale Vitest 3 WebSocket isolation comment on lines 33 to 34 before merging.

## Approach decisions

- `CI` detection in Vitest configs uses `process.env.CI ? <ci> : <local>`, mirroring `vitest.config.mjs:10` (`maxWorkers: process.env.CI ? 4 : 2`).
- Guarding server Vitest runs against Durable Object SQLite disk stalls uses a `30_000` ms timeout rather than moving Miniflare's `TMPDIR` or raising timeouts per file, mirroring `apps/server/test/device-ownership.test.ts:363` (`phon#138`) and `LIMIT_TEST_TIMEOUT_MS` in `apps/server/test/support/callers.ts:46`.

## Confirmed Issues

### 1. Four concurrent Miniflare workers under `CI=true` time out ordinary tests at Vitest's 5,000 ms default `testTimeout` — MEDIUM

- **Location:** `apps/server/vitest.config.ts:39-40`
- **Attribution:** Pre-existing, exposed (wider) — `git show d5ddf7a:apps/server/vitest.config.ts` shows `maxWorkers: 1` with no `testTimeout` (Vitest default `5000` ms) on `$BASE`; `docs/investigations/phon-138/matrix-stall.md` documented that concurrent Miniflare `workerd` SQLite writes under `os.tmpdir()` stall past 5 s on disk and that GitHub's shared VM disk already hit a >5 s timeout on PR #137 even at `maxWorkers: 1`, so `phon#138` raised only `device-ownership.test.ts:363` to `timeout: 30_000`. Commit `f6f3fe5` (`git log --oneline --reverse -S'process.env.CI' d5ddf7a..HEAD`) raises `maxWorkers` from 1 to 4 under `CI`, exposing all other 45 server test files to simultaneous multi-worker storage stalls against the 5,000 ms default.
- **Real-world trigger:** (1) Any local macOS verification run with `CI=true` (such as `CI=true pnpm --filter @phon/server test`, or any tool/harness that exports `CI`), where 4 concurrent `workerd` workers writing SQLite under `os.tmpdir()` stall across workers past 5,000 ms (~36% failure rate observed: 5 of 14 runs failed); (2) GitHub Actions `ubuntu-latest` during shared-VM disk latency spikes (`docs/investigations/phon-138/matrix-stall.md` records a >5 s timeout on PR #137 at `maxWorkers: 1`, and 4 workers quadruple concurrent SQLite writers on that disk, though 21 of 21 Linux CI runs on 2026-12-27 passed under quiet disk conditions).

**Evidence** — `apps/server/vitest.config.ts:38-41`

```ts
    // to the other worktrees.
    maxWorkers: process.env.CI ? 4 : 1,
    isolate: false,
  },
```

**Failure mode** — Running `CI=true pnpm --filter @phon/server exec vitest run` (both default order and `--sequence.shuffle.files`) starts 4 `workerd` processes writing SQLite to `os.tmpdir()`. After sustained writes across the 4 workers, simultaneous storage stalls push ordinary <100 ms tests past Vitest's 5,000 ms default `testTimeout` and fail the run:

- Baseline `env -u CI` (`maxWorkers: 1`, 3 runs): 3 / 3 passed (952 / 952 tests); excluding `inOneLimitPeriod()` (`caller-limits.test.ts`, 30 s timeout) and `device-ownership.test.ts` (30 s timeout), the slowest individual test was 931 ms (`w1-1`) and 1,124 ms (`w1-2`).
- HEAD `CI=true` (`maxWorkers: 4`, 14 runs): **5 / 14 failed** with `Error: Test timed out in 5000ms.`:
  - Shuffled run 1: 1 failed (`45 passed | 1 failed`).
  - Shuffled run 3: 2 failed simultaneously — `test/email-sign-in.test.ts:834` (`lets the right code through after 99 wrong ones`) and `test/birthdate-entry.test.ts:400` (`lifts the youth rule once an admin approves it, and not while it is pending`).
  - Shuffled run 4: 1 failed — `test/email-sign-in.test.ts:1171` (`never answers names to a wrong code, nor to the right one after five wrong ones`).
  - Shuffled run 5: 1 failed — `test/badge.test.ts:219` (`sets the total to the sum of the mentions it lists, and with no drift changes nothing`).
  - Default-order run 2 (exact CI command): **4 workers timed out simultaneously** — `test/birthdate-entry.test.ts`, `test/email-sign-in.test.ts:834`, `test/roster-sync.test.ts`, and `test/small-group-sync.test.ts`.
  - Even in the 4 passing JSON-instrumented `CI=true` runs (3 on Node `v26.3.0`, 1 on Node `v24.16.0`), every run had 3 to 4 ordinary tests stalling together to 2.5 to 4.1 s (`push.test.ts` 4,083 ms, `team-announcements.test.ts` 3,987 ms, `email-sign-in.test.ts` 3,928 ms, `birthdate-entry.test.ts` 3,305 ms, `roster-sync.test.ts` 3,284 ms, `alert-levels.test.ts` 3,209 ms, `deleted-messages.test.ts` 2,558 ms).
- With `--testTimeout=30000` under `CI=true`: 3 / 3 consecutive runs passed (952 / 952 tests each, 0 failures).

**Recommended fix**

```diff
--- a/apps/server/vitest.config.ts
+++ b/apps/server/vitest.config.ts
@@ -37,6 +37,7 @@ export default defineConfig({
     // own storage, so CI uses all 4 of its runner's cores, and one worker locally leaves the laptop
     // to the other worktrees.
     maxWorkers: process.env.CI ? 4 : 1,
+    testTimeout: process.env.CI ? 30_000 : 5_000,
     isolate: false,
   },
 })
```

**Remediation brief**

- **Design intent:** `apps/server/vitest.config.ts` runs 4 concurrent Miniflare workers under `CI` (`maxWorkers: process.env.CI ? 4 : 1`) and 1 worker locally, with `isolate: false` so each worker reuses one Miniflare runtime across its assigned files. Because each Miniflare runtime backs Durable Object storage with SQLite files under `os.tmpdir()`, 4 concurrent workers can hit multi-second disk stalls (documented in `docs/investigations/phon-138/matrix-stall.md`). Setting `testTimeout: process.env.CI ? 30_000 : 5_000` keeps the 4-worker CI mode above those stalls (matching `device-ownership.test.ts:363` and `LIMIT_TEST_TIMEOUT_MS` in `apps/server/test/support/callers.ts:46`) while preserving Vitest's 5,000 ms fail-fast default for 1-worker local runs.
- **Full surface:**
  - `apps/server/vitest.config.ts:39-40` — add `testTimeout: process.env.CI ? 30_000 : 5_000` alongside `maxWorkers: process.env.CI ? 4 : 1`, and update the adjacent comment if explaining the CI timeout (keep it load-bearing, referencing `phon#138` / `docs/investigations/phon-138/matrix-stall.md`).
  - Downstream configs that spread `...base.test` inherit `testTimeout` automatically without edits: `docs/reviews/phon-75/repro/vitest.config.ts:2` and `docs/reviews/phon-76/repro/vitest.config.ts:2`.
  - Per-test / per-describe timeouts in `apps/server/test/email-sign-in.test.ts:592` (`timeout: 60_000`), `apps/server/test/email-sign-in.test.ts:862` (`timeout: LIMIT_TEST_TIMEOUT_MS`), `apps/server/test/caller-limits.test.ts:69` (`timeout: LIMIT_TEST_TIMEOUT_MS`), and `apps/server/test/device-ownership.test.ts:363` (`timeout: 30_000`) override `test.testTimeout` in Vitest and need no edits.
- **Must preserve:**
  - Local 1-worker behaviour (`env -u CI pnpm --filter @phon/server test` runs on 1 `workerd` worker with the 5,000 ms default `testTimeout`, passing all 46 Vitest files / 952 tests and 16 `node --test` tests).
  - CI 4-worker concurrency (`CI=true` runs on 4 `workerd` workers with 4 separate Miniflare storage directories and passes all 46 Vitest files / 952 tests).
  - The 60 s per-test timeout on `apps/server/test/email-sign-in.test.ts:592` and the 30 s timeouts on `caller-limits.test.ts:69`, `email-sign-in.test.ts:862`, and `device-ownership.test.ts:363`.
  - Note on failure of the fix itself: a real infinite hang under `CI=true` now waits 30 s instead of 5 s before Vitest fails the test (still bounded by `.github/workflows/ci.yml:90`'s `timeout-minutes: 10`), and `testTimeout` does not widen the 2,000 ms internal polling deadlines (`apps/server/test/support/expo-push.ts:75,92`, `apps/server/test/support/church.ts:384,407`, `apps/server/test/alert-levels.test.ts:67`, `apps/server/test/badge.test.ts:54`) or the 5,000 ms rate-limit wall-clock assertions (`apps/server/test/connect.test.ts:322,342`, `apps/server/test/email-sign-in.test.ts:587,605`), which remain explicit fail-loud backstops.
- **Do not touch:** Do not change `process.env.CI` to a different env-var check (see Reviewed and Dismissed on `process.env.CI` truthiness), do not flip `isolate: false` to `isolate: true`, and do not change `maxWorkers` from `4` in CI or `1` locally.
- **Proof:** Before the fix, repeating `CI=true pnpm --filter @phon/server exec vitest run --sequence.shuffle.files` five times on macOS reproduces `Error: Test timed out in 5000ms.` on ordinary tests (observed in 5 of 14 runs on `f6f3fe5`, including 4 simultaneous timeouts in a default-order run; stalls are stochastic and typically appear after ~50 s of sustained 4-worker writes per `docs/investigations/phon-138/matrix-stall.md`). After the fix, run:

  ```sh
  for i in 1 2 3 4 5; do CI=true pnpm --filter @phon/server exec vitest run --sequence.shuffle.files || exit 1; done
  env -u CI pnpm --filter @phon/server test
  ```

  All 5 `CI=true` runs and the local `env -u CI` run must pass 46 / 46 Vitest files (952 / 952 tests) with zero timeout failures.

### 2. Comment hygiene — LOW (aggregated)

- `apps/server/vitest.config.ts:33-34` (pre-existing from `b5ea905`, exposed when `f6f3fe5` edited line 34 without updating the legacy Vitest 3 rationale; Cloudflare's `workers/testing/vitest-integration/known-issues/` documents that `@cloudflare/vitest-plugin` supports DO WebSockets with per-file storage isolation and all 7 WebSocket test files passed with `--isolate`) — `// WebSockets to Durable Objects are not supported with per-file storage isolation (the` / `// integration's known issues), so the files of one worker share one runtime.` → `// Reuse one Miniflare runtime per worker (`isolate: false`) to avoid booting a fresh runtime for` / `// each of the test files; the files of one worker share one runtime.`

## Needs Further Investigation

None.

## Reviewed and Dismissed

- `apps/server/vitest.config.ts:39` (`process.env.CI ? 4 : 1` treats `CI=false` or `CI=0` as truthy) — dismissed: mirrors the exact in-repo precedent in `vitest.config.mjs:10` (`maxWorkers: process.env.CI ? 4 : 2`) and `.claude/rules/testing.md:35` (`nearest-in-repo-precedent`); GitHub Actions sets `CI=true`, local shells leave `CI` unset, and `git grep '\bCI='` finds zero callers setting `CI=false` or `CI=0`.
- Cross-worker runtime, Durable Object, R2, and network isolation under `maxWorkers: 4` (`apps/server/vitest.config.ts:39-40`, `apps/server/test/support/setup.ts`, `apps/server/test/support/callers.ts`) — dismissed: `@cloudflare/vitest-plugin@1.8.1`'s `CloudflarePoolWorker.start` calls `getProjectMiniflare` -> `new Miniflare(mfOptions)` per worker; sampling confirmed 4 distinct `workerd` processes and 4 distinct `miniflare-*` directories under `TMPDIR` when `CI=true`, so workers share no `CHURCH_REGISTRY`, R2 bucket, rate-limiter state, or `globalThis.fetch` recorder, while intra-worker files run sequentially with `setup.ts` clearing shared state after each test.
- `nick-vogel/phon#149` Done-looks-like criteria and PR #150 `measured-claims` compliance — dismissed: PR #150 is its own PR with before/after measurements on GitHub's runners verified directly against GitHub Actions API (`52158910493` attempts 1 to 4 server test step = 26 s, 15 s, 19 s, 20 s -> median 19.5 s, range 15 to 26, `n=4`; PR run `52161586578` = 18 s, Vitest 16.69 s), every claim is scoped to its date, set, `n`, and cache state with the 30-day figure clearly labelled an estimate, `.github/workflows/ci.yml` and the required check name are untouched, all 952 Vitest + 16 `node --test` tests run, and local runs stay at 1 worker.
- `.claude/rules/testing.md` rule 5 and `README.md` consistency — dismissed: neither file claims the server runs on 1 worker in CI; only the dated historical investigation `docs/investigations/phon-138/matrix-stall.md:55` (2026-11-14) notes the then-current `maxWorkers: 1` state.
- `CLAUDE.md` alongside `AGENTS.md` at repo root — dismissed: `CLAUDE.md` is a single-line `@AGENTS.md` include, not a competing rules file.

## Minor / nits

- `.claude/rules/testing.md:34-36` documents `vitest.config.mjs` overriding `maxWorkers` to 4 in CI via `process.env.CI` and does not yet mention `apps/server/vitest.config.ts`'s matching `process.env.CI ? 4 : 1` split. Not a defect.

## Test quality

Branch adds or modifies no test files; Phase 4.5 tautology audit skipped. Existing suites (`apps/server` 46 Vitest files / 952 tests + 16 `node --test` tests, root `test:scripts` 12 files / 173 tests) pass under local (`CI` unset) and CI (`--testTimeout=30000`) configurations.

## Before opening the PR

- **CI readiness:** `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`, `pnpm check:private --stdin` (PR #150), `pnpm lint`, `pnpm typecheck`, `pnpm test:scripts`, `env -u CI pnpm --filter @phon/server test`, and GitHub Actions CI checks on PR #150 are green; however, `CI=true pnpm --filter @phon/server exec vitest run` timed out at 5,000 ms in 5 of 14 local runs until `--testTimeout=30000` was applied.
- **Commit hygiene:** working tree was clean on `f6f3fe5` (`phon#149 run the server's tests on four workers in CI`) with GitHub noreply author/committer metadata. Commit this review doc with `phon#149 pre-PR review 1` if keeping it on the branch.
- **Likely reviewer asks:** confirming that 4-worker CI runs stay above `phon#138` SQLite disk stalls across all 46 server test files (Finding 1) and updating the stale WebSocket isolation comment (Finding 2).

## Verdict

**Not ready** (PR #150 is already open; fix Finding 1 before merging). Gate:

- **Must fix before merge:** Finding 1 (MEDIUM) — set `testTimeout: process.env.CI ? 30_000 : 5_000` in `apps/server/vitest.config.ts` so 4-worker `CI=true` runs do not time out ordinary tests at 5,000 ms during concurrent Miniflare SQLite disk stalls.
- **Optional / follow-up:** Finding 2 (LOW, aggregated Comment hygiene) — replace the stale legacy Vitest 3 WebSocket isolation comment in `apps/server/vitest.config.ts:33-34`.

## Remediation — 2026-12-27

| Finding    | Commit                                                                                                    | Proof                                                                                                                                                                                                                                                             | Comments added | Verify verdict                          |
| ---------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | --------------------------------------- |
| 1 (MEDIUM) | `a86cd19` phon#149 pre-PR review 1 finding 1: ordinary tests time out when four workers stall on the disk | red→green: `CI=true pnpm --filter @phon/server exec vitest run --sequence.shuffle.files`. Before: 1 of 6 runs failed, 2 tests stalled to 6.4 and 6.9 s. After: 5 of 5 passed, with stalls up to 7.7 s. One worker with `CI` unset: 952 of 952 and 16 of 16 passed | 1              | fixed                                   |
| 2 (LOW)    | skipped                                                                                                   |                                                                                                                                                                                                                                                                   |                | deferred: a LOW stays unfixed by design |

The proof runs used Node on macOS under a load average of about 60.
