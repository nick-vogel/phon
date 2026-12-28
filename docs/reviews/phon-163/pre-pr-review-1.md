# Pre-PR review: phon#163 Cut what the scripts and their tests do not need

**Branch:** `phon-163-scripts` vs `origin/main` (merge-base `6b267ba`, Merge pull request #168 from nick-vogel/phon-161-unneeded-effects)
**Reviewed at:** HEAD `9e22029` (`Merge remote-tracking branch 'origin/main' into phon-163-scripts`; branch commits `7ebf034`, `f3b0550`, `4c254e8`) + 0 files with uncommitted changes, 18 files total, +178 / −529
**Reviewed against:** `nick-vogel/phon#163` (and parent epic `nick-vogel/phon#156`), `~/Developer/phon-slop-audit-2026-12-27/ledger.csv` and `report.md`, `AGENTS.md`, `CLAUDE.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, and the global rules in `~/.claude/rules/` and `~/.claude/docs/review/rules/`
**Date:** 2026-12-27
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass

## What was verified and how

| Check                                                                       | Method                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Result                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Script test suite                                                           | `pnpm test:scripts` (`vitest run`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | pass: 11 test files, 159 tests passed (15.74s)                                                                                                                                                                                                                                                                                                                                                                                                |
| Lint                                                                        | `pnpm lint` (`biome check .`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | exit 0, 432 files checked (1 pre-existing warning in untouched `docs/reviews/phon-68/repro/a1-group-type-hold-wiped.test.ts:155:69`)                                                                                                                                                                                                                                                                                                          |
| Typecheck                                                                   | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | pass across all 3 workspace packages (`@phon/api-types`, `@phon/app`, `@phon/server`)                                                                                                                                                                                                                                                                                                                                                         |
| Private terms                                                               | `pnpm check:private --range origin/main..HEAD` and full-tree `pnpm check:private`                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | exit 0                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| App and server test suites (`pnpm test`)                                    | not run                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | branch touches only `scripts/`; all 3 workspace packages typechecked via `pnpm typecheck`                                                                                                                                                                                                                                                                                                                                                     |
| Commit metadata, public-repo rules, and open-PR overlap                     | `git log --format="%h \| Author: %an <%ae> \| Committer: %cn <%ce> \| %s" 6b267ba..HEAD`, em-dash grep on added diff lines, and `gh pr view` on open PRs #166, #167, #169, #171, #172                                                                                                                                                                                                                                                                                                                                                                     | GitHub noreply author and committer on all 4 commits, zero em-dashes in added lines, no private terms or real addresses, zero file overlap with other open PRs                                                                                                                                                                                                                                                                                |
| Whole-surface caller audit                                                  | `git grep` across the repo (excluding `docs/reviews/`) for `PER_LANE_NAMES`, `exampleNames`, `expectedNames`, `childEnv`, `profileArgv`, `PROFILES`, `auditLocalEnv`, `formatAudit`, `shadowedNames`, `scrubbedEnv`, `laneNames`, `sopsFile`, `envWithoutGitDiscovery`, `parseJsonc`, `cli.mjs`, `cli.test`                                                                                                                                                                                                                                               | zero stale callers or leftover references to removed exports, fields, or parameters                                                                                                                                                                                                                                                                                                                                                           |
| Differential harness on `scripts/lib/jsonc.mjs` (`$BASE` `6b267ba` vs HEAD) | Extracted `git show 6b267ba:scripts/lib/jsonc.mjs` to `mktemp -d` (no `git worktree add`) and compared `parseJsonc` against HEAD on all 24 committed versions of `apps/server/wrangler.jsonc`, 43 targeted edge cases (`$1`/`$&`/`$$` in strings, `/*/` closed and unclosed, unclosed block comments, unclosed strings with comments/commas, escaped quotes/backslashes, CRLF/CR, trailing commas with comments, unicode whitespace), 3 `SyntaxError` position-preservation cases, and 100,000 randomized structured inputs (2,735 valid, 97,265 invalid) | 0 divergences across all 24 `wrangler.jsonc` commits, all 43 edge cases, all 3 error-position cases, and all 100,000 fuzz inputs                                                                                                                                                                                                                                                                                                              |
| Hostile `GIT_DIR` and `TMPDIR` leak probe                                   | Created a scratch sentinel repo and empty `TMPDIR` in `mktemp -d` and ran `TMPDIR="$SCRATCH/tmp" GIT_DIR="$SCRATCH/dummy/.git" GIT_WORK_TREE="$SCRATCH/dummy" pnpm test:scripts`                                                                                                                                                                                                                                                                                                                                                                          | all 11 files / 159 tests passed; sentinel repo untouched (1 commit `Sentinel`, `user.email = original@example.com`); 0 leftover dirs from `useTempDirs()`, `check-release-tag.test.mjs`, `check-rollback-target.test.mjs`, or `dev-server.test.mjs`; 1 pre-existing leaked `private-terms-*` dir from `scripts/check-private-terms.test.mjs:473-483` (confirmed standalone, Finding 1)                                                        |
| Base-checkout oracle and targeted mutation checks (Phase 4.5)               | Checked `git diff 6b267ba -- scripts/lib/cli.mjs scripts/check-release-tag.mjs scripts/smoke-check.mjs` (0 lines changed), then ran two scratch-copy mutations in `mktemp -d` against `scripts/lib/cli.mjs`: Mutation A (`strict: false` in `parseArgs`) and Mutation B (stripping option `default`s)                                                                                                                                                                                                                                                     | full base-checkout test run not run (no `git worktree add` on non-Claude run); the added and widened CLI tests replace deleted `scripts/lib/cli.test.mjs` against unchanged CLI code; Mutation A caused `check-release-tag.mjs --newst` to exit `0` instead of `2`, and Mutation B caused `smoke-check.mjs` with workflow args to exit `2` (`--attempts takes a whole number from 1`), proving both tests go red when the guarded rules break |
| Tautology, removal-test, and ledger audit (Phase 4.5)                       | Read all 18 touched files, `scripts/lib/cli.mjs`, `scripts/check-private-terms.mjs`, `scripts/check-release-tag.mjs`, `scripts/check-rollback-target.mjs`, `scripts/smoke-check.mjs`, `scripts/dev-server.test.mjs`, and all 18 `scripts/` rows of `ledger.csv`                                                                                                                                                                                                                                                                                           | 1 new test + 1 widened test, 15 removed tests (every replacement verified against production code and every `ledger.csv` "must stay" condition satisfied), 0 removal tests, 0 tautology shapes, 0 fixed-copy tests                                                                                                                                                                                                                            |

**Overall:** The branch meets every acceptance criterion and invariant of `nick-vogel/phon#163` for the `scripts/` area. Dropping the empty per-lane machinery from the env wrapper, simplifying `parseJsonc` to two regex passes, sharing `scratch-repo.mjs` (with `envWithoutGitDiscovery` wired in) and `temp-dirs.mjs`, and removing the 15 redundant or helper-only tests preserve behaviour cleanly: lint, typecheck, private-terms checks, all 159 script tests, the `jsonc.mjs` differential harness (100,000+ inputs and all 24 committed `wrangler.jsonc` versions), the hostile-`GIT_DIR` probe, and both CLI mutation checks pass. Two LOW findings remain (a pre-existing temp-dir leak in `scripts/check-private-terms.test.mjs`, and a one-line dangling pronoun in a test name in `scripts/lib/repo-root.test.mjs`), neither of which blocks opening or merging the PR.

## Confirmed Issues

### 1. Multi-repo test in `check-private-terms.test.mjs` leaks a temporary git repository on every run — LOW

- **Location:** `scripts/check-private-terms.test.mjs:473-483` (cleanup mechanism at `scripts/check-private-terms.test.mjs:17-24, 39-43`)
- **Attribution:** Pre-existing, untouched — `git show 6b267ba:scripts/check-private-terms.test.mjs` lines 520–530 already call `scratch()` and then `named()` (which calls `scratch()` again) without cleaning the first `dir`, while lines 17–24 track only a single `dir` slot. Commit `7ebf034` refactored `scratch()` to call `initScratchRepo` without changing the single-slot `dir` cleanup.
- **Real-world trigger:** Every local or CI run of `pnpm test:scripts` leaves one `private-terms-*` temporary git repository directory behind in `TMPDIR`, violating `.claude/rules/testing.md` rule 4 ("always clean up temp directories"). No user or production path is affected (LOW).

**Evidence** — `scripts/check-private-terms.test.mjs:17-24, 39-43, 473-483`

```js
let dir
afterEach(async () => {
  if (dir) {
    await rm(dir, { recursive: true, force: true })
    dir = undefined
  }
})
```

```js
async function scratch() {
  const created = await initRepo()
  dir = created.repo
  return created.head
}
```

```js
const first = await scratch()
...
const close = [`Chrome ${IPV4}`, `on node2.${IPV4}`, `intersection ${IPV4}`, `::ffff:${IPV4}`]
expect(await named(close, HOLDS_IPV4)).toEqual(all(close, true))
```

**Failure mode** — `passes the documentation ranges, loopback, version and section numbers, and what only looks like IPv6` calls `scratch()` at line 473 (storing repo 1 in `dir`) and then `named()` at line 483, which calls `scratch()` again at line 413 and overwrites `dir` with repo 2. `afterEach` deletes only `dir` (repo 2), leaving repo 1 behind in `TMPDIR`. Verified by execution: running that single test with an isolated `TMPDIR` exited 0 and left `private-terms-KqLotm` in `TMPDIR`.

**Recommended fix**

```diff
--- a/scripts/check-private-terms.test.mjs
+++ b/scripts/check-private-terms.test.mjs
@@ -14,13 +14,14 @@
 const HOLDS_IPV4 = 'holds an IP address outside the documentation ranges'
 const HOLDS_IPV6 = 'holds an IPv6 address outside 2001:db8::/32'
 
+const dirs = []
 let dir
 afterEach(async () => {
-  if (dir) {
-    await rm(dir, { recursive: true, force: true })
-    dir = undefined
+  while (dirs.length > 0) {
+    await rm(dirs.pop(), { recursive: true, force: true })
   }
+  dir = undefined
 })
 
 function git(...args) {
@@ -38,6 +39,7 @@
 async function scratch() {
   const created = await initRepo()
   dir = created.repo
+  dirs.push(dir)
   return created.head
 }
```

And remove the three now-redundant manual `await rm(dir, { recursive: true, force: true })` lines inside multi-`scratch()` tests at `scripts/check-private-terms.test.mjs:441`, `557`, and `571`.

**Remediation brief**

- **Design intent:** `scripts/check-private-terms.test.mjs` has two kinds of scratch repositories: per-test repos created via `scratch()` (cleaned in `afterEach`) and one read-only `sharedDir` created via `initRepo()` in `beforeAll` (cleaned in `afterAll`). Tracking every `scratch()` repo in a `dirs` list drained by `afterEach` mirrors `scripts/lib/temp-dirs.mjs` so multi-repo tests cannot leak earlier repos even on mid-test failures, while leaving `sharedDir` managed by `beforeAll`/`afterAll`.
- **Full surface:** `scripts/check-private-terms.test.mjs:17-24` (`dirs` + `afterEach`), `scripts/check-private-terms.test.mjs:39-43` (`scratch()` pushes to `dirs`), and redundant manual cleanups at `scripts/check-private-terms.test.mjs:441`, `557`, and `571`. Verified that `scripts/check-release-tag.test.mjs` and `scripts/check-rollback-target.test.mjs` never call `scratch()` twice in one test and leaked 0 dirs under the `TMPDIR` probe.
- **Must preserve:** `dir` continues pointing at the most recent `scratch()` repo for `git()`, `commit()`, and `check()`; `initRepo()` does not push to `dirs` so `sharedDir` at `scripts/check-private-terms.test.mjs:360-368` stays intact across `read-only stdin and CLI argument checks`; all 45 tests in `scripts/check-private-terms.test.mjs` pass.
- **Do not touch:** `scripts/lib/scratch-repo.mjs` (`initScratchRepo` must not register `afterEach` at module scope because `vitest.config.mjs` sets `isolate: false` and `beforeAll` also calls `initScratchRepo`; see Reviewed and Dismissed).
- **Proof:**

```sh
SCRATCH=$(mktemp -d)
TMPDIR="$SCRATCH" pnpm exec vitest run scripts/check-private-terms.test.mjs -t "passes the documentation ranges"
find "$SCRATCH" -maxdepth 1 -name 'private-terms-*'
rm -rf "$SCRATCH"
```

Before the fix, `find` prints one leaked `private-terms-*` directory; after the fix, `find` prints nothing and `pnpm test:scripts` passes all 159 tests.

### 2. Comment hygiene — LOW (aggregated)

- `scripts/lib/repo-root.test.mjs:100` — `it('calls it before the first spawn, not after', () => {` → `it('calls runFromRepoRoot before the first spawn, not after', () => {` _(the preceding test that gave "it" its antecedent, `has every one of them call runFromRepoRoot`, was deleted in `7ebf034`; `tests-state-a-rule`)_

## Needs Further Investigation

None.

## Reviewed and Dismissed

- `scripts/lib/jsonc.mjs:5-16` (replacing the two character loops with two regex passes) — dismissed: differential harness comparing `$BASE` (`6b267ba`) vs HEAD found 0 divergences across all 24 committed versions of `apps/server/wrangler.jsonc`, 43 edge cases (including `$1`/`$&`/`$$` inside strings, `/*/`, unclosed block comments and strings, escaped backslashes/quotes, CRLF/CR, trailing commas beside comments), 3 `SyntaxError` position checks, and 100,000 randomized structured inputs.
- `scripts/lib/local-env.mjs`, `scripts/lib/with-env.mjs`, `scripts/with-env.mjs`, `scripts/check-local-env.mjs` (removing `PER_LANE_NAMES`, `exampleNames`, `sopsFile`, `dropped`, `laneNames`, and unused `profileArgv` params `root`/`execPath`, tracked as `batch10-06` / `batch10-21`) — dismissed: `report.md:123` recommended removal (matching sibling `#163` PRs #171 and #172 which carry the other owner-decision "Remove" rows), `git grep` confirmed zero stale callers, `local-env.mjs:10-11` documents the intentional divergence from the twin repos, and `childEnv({ env, dotenv })` handles `dotenv: null` cleanly via object spread.
- `scripts/lib/scratch-repo.mjs` and `scripts/lib/temp-dirs.mjs` (cleanup under `vitest.config.mjs` `isolate: false`, and `envWithoutGitDiscovery` isolation) — dismissed: the hostile `GIT_DIR` + `TMPDIR` probe proved all 159 tests pass, the external `GIT_DIR` repo stays untouched, and `useTempDirs()` leaks 0 directories across `run-child.test.mjs`, `with-env.test.mjs`, and `with-env-cli.test.mjs`.
- `scripts/check-private-terms.mjs`, `scripts/check-release-tag.mjs`, `scripts/check-rollback-target.mjs` (not calling `envWithoutGitDiscovery()` in production scripts) — dismissed: intentional; those scripts must inspect the caller's repository (including inside git hooks where `GIT_DIR` names that repo), whereas only the scratch-repo test harness strips `GIT_DIR`.
- Removal of 15 tests across `cli.test.mjs`, `check-private-terms.test.mjs`, `repo-root.test.mjs`, `local-env.test.mjs`, and `with-env.test.mjs` — dismissed: every `ledger.csv` "must stay" test and condition is preserved, `check-private-terms.mjs:290-294` confirmed `--stdin` uses the same `scan()` and `terms` regexes as tree/range/message, `repo-root.test.mjs:105` (`call === -1 || call > firstSpawnIndex(code)`) still fails on any spawning script missing `runFromRepoRoot()`, `with-env.test.mjs:257` pins wrapped vs bare `package.json` scripts, and Mutations A and B proved the replacement CLI tests fail when `strict` parsing or option defaults break.
- `scripts/check-private-terms.test.mjs:352-355` (replacing raw `spawnSync` with `GIT_COMMITTER_EMAIL` by `git('commit', ..., '--author', clean)`) — dismissed: `user.email` was set to `me@retired-host-01.example` three lines earlier, so passing a clean `--author` isolates the committer address while also routing the commit through `gitIn` (`envWithoutGitDiscovery`).
- `CLAUDE.md` alongside `AGENTS.md` at repo root — dismissed: `CLAUDE.md` is a single-line `@AGENTS.md` include, not a competing rules file.

## Minor / nits

None.

## Test quality

Tests added: 1 new test (`scripts/check-release-tag.test.mjs:189-195`) + 1 widened test (`scripts/smoke-check.test.mjs:76-77`), replacing deleted `scripts/lib/cli.test.mjs` · green against `$BASE` (assert nothing new): 0 vacuous tests — `scripts/lib/cli.mjs`, `scripts/check-release-tag.mjs`, and `scripts/smoke-check.mjs` have 0 diff lines vs `$BASE` (`6b267ba`), so both tests pass at `$BASE` by design as replacements for `cli.test.mjs`, and Mutations A (`strict: false`) and B (stripping option `default`s) proved both tests fail immediately when the guarded `cli.mjs` rules break (full base-checkout test run was not run because non-Claude runs forbid `git worktree add`) · removal tests: 0 · tautology shapes found: 0 · no test-quality blockers.

## Before opening the PR

- **CI readiness:** `pnpm test:scripts` (11 files, 159 tests), `pnpm lint`, `pnpm typecheck`, `pnpm check:private --range origin/main..HEAD`, and `pnpm check:private` all pass cleanly.
- **Commit hygiene:** working tree is clean on `9e22029` (branch commits `7ebf034`, `f3b0550`, `4c254e8` plus merge from `origin/main`); all commits use a GitHub noreply author and committer. Commit this review doc if keeping it on the branch (`phon#163 pre-PR review 1`).
- **Likely reviewer asks:** none expected; both LOW findings (Finding 1 pre-existing temp-dir leak, Finding 2 one-line test-name pronoun) can ship as follow-ups or be cleaned up optionally.

## Verdict

**Ready with follow-ups.** Zero CRITICAL, HIGH, or MEDIUM findings block opening or merging the PR. Finding 1 (LOW, pre-existing temp-dir leak in `scripts/check-private-terms.test.mjs`) is follow-up ticket material, and Finding 2 (LOW, Comment hygiene) is a one-line test-name clarification.
