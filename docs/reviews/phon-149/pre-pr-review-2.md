# Pre-PR review: phon#149 run the server's tests on four workers in CI (re-check)

**Branch:** `phon-149-server-workers` vs `origin/main` (merge-base `d5ddf7a`, `Merge pull request #148 from nick-vogel/phon-89-push-token-log`)
**Reviewed at:** HEAD `f9a7ad4` (`phon#149 pre-PR review 1 closure table`) + 0 files with uncommitted changes, 2 files total on branch (+153 / -4); re-check scope: 1 fix commit (`a86cd19`), 1 file (`apps/server/vitest.config.ts`), +2 / -0
**Re-checked doc:** `docs/reviews/phon-149/pre-pr-review-1.md` (added at `f894a2a`, `phon#149 pre-PR review 1`)
**Scope:**

- `a86cd19` (`phon#149 pre-PR review 1 finding 1: ordinary tests time out when four workers stall on the disk`)

**Reviewed against:** `docs/reviews/phon-149/pre-pr-review-1.md` (confirmed finding 1, its remediation brief, approach decisions, and closure table), `AGENTS.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, and `~/.claude/docs/review/recheck.md`
**Date:** 2026-12-27
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass

## What was verified and how

| Check                                                           | Method                                                                                                                                                                  | Result                                                                                                                                                                                                                                                                                                       |
| --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Scope and closure-table match                                   | `git log --reverse --format='%H %s' f894a2a..HEAD --grep "pre-PR review 1 finding"` and `git show --stat a86cd19 f9a7ad4`                                               | Exact match: `a86cd19` matches Finding 1 in the closure table of `pre-pr-review-1.md`; `f9a7ad4` edits only `docs/reviews/phon-149/pre-pr-review-1.md`                                                                                                                                                       |
| Finding 1 proof (`CI=true`, 4 workers, shuffled)                | 5 consecutive runs of `CI=true pnpm --filter @phon/server exec vitest run --sequence.shuffle.files`                                                                     | 5 / 5 passed: 46 / 46 Vitest files (952 / 952 tests) each, 0 timeout failures (durations: 15.46 s, 16.32 s, 25.35 s, 14.96 s, 16.25 s)                                                                                                                                                                       |
| Local server test suite (`CI` unset, 1 worker)                  | `env -u CI pnpm --filter @phon/server test`                                                                                                                             | Pass: 46 / 46 Vitest files (952 / 952 tests, 49.95 s) and 6 `node --test` suites (16 / 16 tests, 3.37 s)                                                                                                                                                                                                     |
| Regression check: parent (`a86cd19^`) vs HEAD config evaluation | Side-by-side Node evaluation of `git show a86cd19^:apps/server/vitest.config.ts` (in `mktemp -d`) and HEAD `apps/server/vitest.config.ts` with `CI` unset and `CI=true` | Pass: with `CI` unset, `maxWorkers` stays `1`, `isolate` stays `false`, and `testTimeout` is `5000` (matching Vitest's `5000` ms default when unset on `a86cd19^`); with `CI=true`, `maxWorkers` stays `4`, `isolate` stays `false`, and `testTimeout` changes from unset (`5000`) to `30000`                |
| Per-test timeouts and downstream config spreaders               | `git grep -n 'timeout:' apps/server/test/` and read `docs/reviews/phon-75/repro/vitest.config.ts` and `docs/reviews/phon-76/repro/vitest.config.ts`                     | Pass: explicit per-test/per-describe overrides (`email-sign-in.test.ts:592` `60_000`, `:862` `LIMIT_TEST_TIMEOUT_MS`, `caller-limits.test.ts:69` `LIMIT_TEST_TIMEOUT_MS`, `device-ownership.test.ts:363` `30_000`) are untouched; both repro configs spread `...base.test` and inherit `testTimeout` cleanly |
| Typecheck                                                       | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                                  | Pass across all 3 workspace packages (`@phon/api-types`, `@phon/app`, `@phon/server`)                                                                                                                                                                                                                        |
| Lint                                                            | `pnpm lint` (`biome check .`)                                                                                                                                           | Exit 0, 410 files checked (1 pre-existing warning in untouched `docs/reviews/phon-68/repro/a1-group-type-hold-wiped.test.ts:155:69`)                                                                                                                                                                         |
| Private terms and commit hygiene                                | `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`, commit author/committer check, and em-dash / home-path grep on `a86cd19`                          | Exit 0 on both private-terms checks; GitHub noreply author/committer on `a86cd19` and `f9a7ad4`; 0 em-dashes and 0 home paths in added lines                                                                                                                                                                 |
| GitHub Actions checks on PR #150 (`f9a7ad4`)                    | `gh pr view 150 --repo nick-vogel/phon --json headRefOid,state,statusCheckRollup`                                                                                       | All 5 active checks completed `SUCCESS` on HEAD `f9a7ad4` (`Look for an open pull request`, `Lint, type check and scripts`, `App tests`, `Server tests`, `Lint, type check and test`)                                                                                                                        |
| Root script tests and `@phon/app` test suite                    | not run locally                                                                                                                                                         | Fix commit `a86cd19` touches only `apps/server/vitest.config.ts`; both `Lint, type check and scripts` and `App tests` passed on GitHub Actions for HEAD `f9a7ad4`, and `@phon/app` typecheck passed locally                                                                                                  |

**Overall:** Finding 1 (MEDIUM) from `pre-pr-review-1.md` is closed by `a86cd19`, and no regressions were introduced. Under `CI=true`, 5 consecutive shuffled 4-worker server Vitest runs passed all 46 files (952 / 952 tests) with zero timeout failures, local `env -u CI` runs keep 1 worker and the 5,000 ms timeout (952 / 952 Vitest + 16 / 16 `node --test`), and typecheck, lint, private-terms checks, and GitHub Actions checks on PR #150 are all green. Finding 2 (LOW, aggregated comment hygiene) from `pre-pr-review-1.md` remains deferred by design.

## Prior-review closure

Checking `docs/reviews/phon-149/pre-pr-review-1.md` (2 confirmed findings: 1 MEDIUM, 1 LOW):

- **Finding 1 (MEDIUM): Closed** (`a86cd19`, `phon#149 pre-PR review 1 finding 1: ordinary tests time out when four workers stall on the disk`): `apps/server/vitest.config.ts:40-41` sets `testTimeout: process.env.CI ? 30_000 : 5_000` with a one-line load-bearing comment referencing `phon#138`, matching the brief and Approach decisions in `pre-pr-review-1.md`. All 5 consecutive `CI=true` shuffled runs (46 / 46 files, 952 / 952 tests each) and the local `env -u CI` run (46 / 46 Vitest files + 16 / 16 `node --test` tests) passed with zero timeouts.
- **Finding 2 (LOW): Untouched (deferred)**: The stale legacy Vitest 3 WebSocket isolation comment in `apps/server/vitest.config.ts:33-34` was intentionally skipped as a LOW finding in `pre-pr-review-1.md`'s closure table and remains optional follow-up work.

Summary: 1 of 1 remediated MEDIUM finding fully closed; 0 partially closed; 1 LOW finding intentionally deferred; 0 regressions.

## Approach decisions

Carried forward unchanged from `docs/reviews/phon-149/pre-pr-review-1.md`:

- `CI` detection in Vitest configs uses `process.env.CI ? <ci> : <local>`, mirroring `vitest.config.mjs:10` (`maxWorkers: process.env.CI ? 4 : 2`).
- Guarding server Vitest runs against Durable Object SQLite disk stalls uses a `30_000` ms timeout under `CI` rather than moving Miniflare's `TMPDIR` or raising timeouts per file, mirroring `apps/server/test/device-ownership.test.ts:363` (`phon#138`) and `LIMIT_TEST_TIMEOUT_MS` in `apps/server/test/support/callers.ts:46`.

## Confirmed Issues

None.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- Added comment in `a86cd19` (`apps/server/vitest.config.ts:40`, `// Four runtimes writing at once can stall together on the disk for seconds (phon#138).`): dismissed. Explains a non-obvious runtime constraint backed by `phon#138` and matches the remediation brief's explicit allowance for a load-bearing comment.
- Local 1-worker behavior and explicit per-test timeouts under `testTimeout: process.env.CI ? 30_000 : 5_000` (`apps/server/vitest.config.ts:41`): dismissed. Side-by-side config evaluation against `a86cd19^` confirmed identical `maxWorkers: 1`, `isolate: false`, and `5000` ms timeout when `CI` is unset, `env -u CI pnpm --filter @phon/server test` passed 952 / 952 Vitest tests and 16 / 16 `node --test` tests, and per-test/per-describe timeout overrides remain intact.

## Minor / nits

None.

## Test quality

Re-check scope adds or modifies no test files (`a86cd19` edits only `apps/server/vitest.config.ts`). Phase 4.5 tautology audit skipped.

## Before opening the PR

- **CI readiness:** `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`, `pnpm lint`, `pnpm typecheck`, 5x `CI=true` shuffled server Vitest runs, `env -u CI pnpm --filter @phon/server test`, and all GitHub Actions checks on PR #150 (`f9a7ad4`) are green.
- **Commit hygiene:** Working tree had 0 uncommitted changes on `f9a7ad4` with GitHub noreply author/committer across all commits. This re-check adds only `docs/reviews/phon-149/pre-pr-review-2.md`.
- **Likely reviewer asks:** Deferred Finding 2 (LOW, stale Vitest 3 WebSocket isolation comment in `apps/server/vitest.config.ts:33-34`) can be cleaned up in a follow-up if desired.

## Verdict

**Ready to merge** (PR #150 is open and green; Finding 2 LOW from `pre-pr-review-1.md` remains optional follow-up). Finding 1 (MEDIUM) from `pre-pr-review-1.md` is closed with executed proof, and no regressions were introduced.
