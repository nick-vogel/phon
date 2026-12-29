# Pre-PR review: phon#194 Run every check at once with pnpm gate (re-check of review 1)

**Branch:** `phon-194-gate` vs `origin/main` (merge-base `e243281e9a461e549af774c10320bf6f7a391df8`, "Merge pull request #180 from nick-vogel/phon-10-shared-store")
**Reviewed at:** HEAD `38553df87600bf2f479f548c8b15c3fe9fbe23b9` ("phon#194 pre-PR review 1 remediation"), 0 uncommitted files, 0 untracked
**Re-checked doc:** `docs/reviews/phon-194/pre-pr-review-1.md` (added at `4ba806d461bb43f84fe904e24d6f618a9ee557eb`, "phon#194 pre-PR review 1")
**Scope (fix commits):** `da3f418ed3e9874946ea2e7b56fb91861ba90373` ("phon#194 pre-PR review 1 finding 2: a named or multiline check in CI was not compared with the gate") and `a825bad42a4040f70e0e646a58a896d5ed1bc04a` ("phon#194 pre-PR review 1 finding 1: a gate that could not start its checks kept its turn"), 3 files changed, +117 / -24. Matches the closure table in `docs/reviews/phon-194/pre-pr-review-1.md`.
**Reviewed against:** `docs/reviews/phon-194/pre-pr-review-1.md` (findings 1 and 2, Approach decisions, and preserved repros), `AGENTS.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, and `.github/workflows/ci.yml`.
**Date:** 2026-12-29
**Reviewer:** Gemini through Antigravity (Gemini Neon (High)) + verify pass

## What was verified and how

| Check                                    | Method                                                                                                                                                                | Result                                                                                                                                                                                                                                                                       |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Surface and SHAs                         | `git log --diff-filter=A` for `pre-pr-review-1.md`, `--grep "pre-PR review 1 finding"`, `git cat-file -t`, `git status --porcelain`                                   | Clean working tree. Two fix commits match review 1's closure table (`da3f418`, `a825bad`). All cited SHAs verified.                                                                                                                                                          |
| Finding 1 repro                          | `sh docs/reviews/phon-194/repro/gate-errors.sh`                                                                                                                       | Exited 0. Both `ENOTDIR` and `ENOENT` exited 1 without hitting the 10 s timeout, and `ENOTDIR` printed every check name (`lint`, `types`, `private tree`, `private commits`, `scripts`, `server`, `app`).                                                                    |
| Finding 1 turn handoff and batch failure | Scratch copies of `scripts/gate.mjs` and `scripts/lib/gate.mjs` on free loopback ports exercising `ENOENT`, `ENOTDIR`, and mid-batch `ENAMETOOLONG` with a live child | All three exited 1, stopped active children (`childAlive=false`), and handed the port to a second `takeTurn` immediately (`nextGateWaitMessages=0`).                                                                                                                         |
| Finding 1 regression vs parent           | Compared `a825bad^:scripts/lib/gate.mjs` and HEAD in `mktemp -d` on passing check, exit code 3, and async `ENOENT`                                                    | Identical failure lists and `running.size === 0` on both sides.                                                                                                                                                                                                              |
| Finding 2 repro                          | `sh docs/reviews/phon-194/repro/ci-drift.sh`                                                                                                                          | Exited 0. Baseline passed; `caught inline`, `caught named`, `caught block`.                                                                                                                                                                                                  |
| Finding 2 regression vs parent           | Compared `da3f418^:scripts/lib/gate.test.mjs` and HEAD in `mktemp -d` across 20 workflow variants, then confirmed divergence in Vitest                                | All named, block (`\|`, `\|-`, `>-`), conditional, reversed-key, flow-mapping, quoted-key, non-pnpm, and plain new-job cases caught on HEAD. One LOW regression proved in Vitest: a new job after `open-pr` or `check` with an inline `# comment` on its header line. See 1. |
| Script test suite                        | `pnpm test:scripts`                                                                                                                                                   | Passed (12 test files, 173 tests, including all 14 tests in `scripts/lib/gate.test.mjs`).                                                                                                                                                                                    |
| Lint, typecheck, privacy                 | `pnpm lint`, `pnpm typecheck`, `pnpm check:private`, `pnpm check:private --range origin/main..HEAD`                                                                   | All passed (0 errors, 0 findings).                                                                                                                                                                                                                                           |
| App and server suites                    | Not re-run                                                                                                                                                            | Fix commits touched only `scripts/gate.mjs`, `scripts/lib/gate.mjs`, and `scripts/lib/gate.test.mjs`; no `apps/` files changed since review 1.                                                                                                                               |

**Overall:** Both MEDIUM blockers from `pre-pr-review-1.md` are closed and verified by their preserved repros and added regression tests. No functional regression was found in the gate CLI or runner. One LOW test-parser regression was proved in the CI-comparison helper (a new check job added directly after `open-pr` or `check` with an inline comment on its job-header line is silently merged into the excluded bookkeeping job). The branch is ready to open a PR, with that LOW item and review 1's deferred LOW README note as optional follow-ups.

## Prior-review closure

- **Fully fixed (2):** Finding 1 (`a825bad`, MEDIUM) and Finding 2 (`da3f418`, MEDIUM).
- **Partially fixed (0):** None.
- **Untouched (1):** Finding 3 (LOW, `README.md:21` comment hygiene), intentionally deferred in `pre-pr-review-1.md`'s remediation table.

## Approach decisions

Carried forward unchanged from `docs/reviews/phon-194/pre-pr-review-1.md`:

- Keep the lock for the lifetime of the checks. Handle both ways a child can fail to start, following `scripts/lib/run-child.mjs`, and always release the acquired turn when execution ends.
- Compare workflow steps with the actual gate command list. Treat the workflow as the independent source, including named steps like those already in this repository. Keep local environment validation separate.
- The comparison reads the workflow by its lines and not with a YAML parser, which would be a new dependency for one test (finding 2). It reads every job but the two named as bookkeeping, and a form it cannot read shows up as a missing check.
- A check whose output cannot be written fails the whole gate, which stops the others and frees its turn (finding 1).

## Confirmed Issues

### 1. A new CI job with an inline header comment after a bookkeeping job is silently skipped — LOW

- **Location:** `scripts/lib/gate.test.mjs:32`
- **Attribution:** Introduced by fix commit `da3f418ed3e9874946ea2e7b56fb91861ba90373` ("phon#194 pre-PR review 1 finding 2: a named or multiline check in CI was not compared with the gate"). `git show da3f418^:scripts/lib/gate.test.mjs` scanned all `- run: pnpm ...` lines without job splitting, and `git log --oneline --reverse -S 'NO_CHECKS' e243281e..HEAD` returns only `da3f418`.
- **Real-world trigger:** A maintainer adds a new check job to `.github/workflows/ci.yml` immediately after `open-pr:` or `check:` and places an inline YAML comment on the job key line itself (for example, `  build: # dry-run`). None of the four workflows currently under `.github/workflows/` put inline comments on job headers (comments sit on the line above), and jobs placed after `tooling`, `test-app`, or `test-server` are still scanned, so attainability is low and the consequence is limited to a missed CI-drift test failure.

**Evidence**

```js
/** Each command line a workflow runs, from a step with or without a name, on one line or in a block. */
function commandsIn(workflow) {
  const jobs = workflow.slice(workflow.search(/^jobs:$/m)).split(/^ {2}(?=[\w-]+:$)/m)
  const lines = jobs
    .slice(1)
    .filter((job) => !NO_CHECKS.includes(job.slice(0, job.indexOf(':'))))
```

**Failure mode**

Because the lookahead `(?=[\w-]+:$)` anchors `$` directly after `:`, a job header with trailing whitespace or an inline comment (`  build: # dry-run`) does not split from the preceding job. When the preceding job is in `NO_CHECKS` (`open-pr` or `check`), the new job's lines stay attached to that excluded job and are filtered out. Proved in Vitest on a scratch copy of `.github/workflows/ci.yml` with `  build: # dry-run` appended after `check`: `da3f418^` failed the test (caught `pnpm build`), while HEAD passed the test (`vitest exit: 0`, missed `pnpm build`).

**Recommended fix**

Allow optional trailing whitespace and an optional `# ...` comment after the job header colon in the split lookahead:

```diff
-  const jobs = workflow.slice(workflow.search(/^jobs:$/m)).split(/^ {2}(?=[\w-]+:$)/m)
+  const jobs = workflow.slice(workflow.search(/^jobs:$/m)).split(/^ {2}(?=[\w-]+:\s*(?:#.*)?$)/m)
```

**Remediation brief**

- **Design intent:** `commandsIn` splits the `jobs:` section of `.github/workflows/ci.yml` into top-level job blocks (indented by two spaces) so `NO_CHECKS` (`open-pr`, `check`) can be excluded without hiding any other job. Every property inside a job is indented four or more spaces, and `job.slice(0, job.indexOf(':'))` reads the job ID up to the colon regardless of trailing whitespace or an inline comment.
- **Full surface:** `scripts/lib/gate.test.mjs:32` (`commandsIn` job-split pattern) and `scripts/lib/gate.test.mjs:68-80` (add a test case or assertion covering a job added after `check` with an inline comment on its header).
- **Must preserve:** Keep excluding `open-pr` and `check`, keep splitting only at two-space job headers with no non-comment value after `:`, and keep all 14 tests in `scripts/lib/gate.test.mjs` and `sh docs/reviews/phon-194/repro/ci-drift.sh` green.
- **Do not touch:** `NO_CHECKS = ['open-pr', 'check']` (recorded Approach decision; see Dismissed below), `scripts/gate.mjs`, `scripts/lib/gate.mjs`, and `.github/workflows/ci.yml`.
- **Proof:** Run from the repo root (currently exits 1 because Vitest passes and misses `pnpm build`; must exit 0 after the fix, followed by `pnpm test:scripts` and `sh docs/reviews/phon-194/repro/ci-drift.sh`):

```sh
node --input-type=module -e '
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(), "phon-194-recheck-"));
try {
  mkdirSync(join(dir, "scripts"), { recursive: true });
  mkdirSync(join(dir, ".github/workflows"), { recursive: true });
  symlinkSync(join(process.cwd(), "node_modules"), join(dir, "node_modules"));
  cpSync("scripts/lib", join(dir, "scripts/lib"), { recursive: true });
  cpSync("vitest.config.mjs", join(dir, "vitest.config.mjs"));
  cpSync("package.json", join(dir, "package.json"));
  const ci = readFileSync(".github/workflows/ci.yml", "utf8");
  writeFileSync(join(dir, ".github/workflows/ci.yml"), ci + "\n  build: # dry-run\n    runs-on: ubuntu-latest\n    steps:\n      - run: pnpm build\n");
  const r = spawnSync("pnpm", ["exec", "vitest", "run", "--root", dir, "scripts/lib/gate.test.mjs", "-t", "are all the checks CI runs"], { encoding: "utf8" });
  process.exitCode = r.status === 0 ? 1 : 0;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
'
```

## Needs Further Investigation

None.

## Reviewed and Dismissed

- New `pnpm` step added inside the `check` or `open-pr` job: intentionally excluded by `NO_CHECKS = ['open-pr', 'check']`, which is recorded in `pre-pr-review-1.md`'s Approach decisions as the two bookkeeping jobs.
- `running` set cleanup after an asynchronous `ENOENT` spawn failure (`scripts/lib/gate.mjs:69`): verified by execution on both `a825bad^` and HEAD that `child` emits `close` after `error` and `running.size` returns to `0`.
- Releasing the loopback port after a CLI startup or mid-batch log failure (`scripts/gate.mjs:23-35`, `scripts/lib/gate.mjs:54-79`): verified by execution on `ENOENT`, `ENOTDIR`, and `ENAMETOOLONG` with an active child that the CLI exits 1, terminates running children, and immediately frees the port for the next waiter.
- Line-based YAML edge cases already missed before the fix (plain folded scalar continuation after `pnpm lint`, `pnpm install --frozen-lockfile && pnpm build`, and block content at the same column as `run:`): verified that `da3f418^` also passed on all three, so none is a regression from the fix commits.

## Minor / nits

- `docs/reviews/phon-194/pre-pr-review-1.md:3-6` has trailing spaces flagged by `git diff --check` (outside the fix commits).
- Review 1's finding 3 (`README.md:21` listing `pnpm env:check` under the gate's description) remains deferred as recorded in `pre-pr-review-1.md`.

## Test quality

Fix commits `da3f418` and `a825bad` expanded `scripts/lib/gate.test.mjs` from 7 tests to 14 tests (5 parameterized workflow-shape cases, 1 synchronous `ENOTDIR` check case, 1 log-failure batch-stop case, and 1 CLI startup-error turn-release case). All 14 pass in `pnpm test:scripts` and directly cover the failure modes from review 1. A full tautology audit was not run because this pass is a `--recheck`.

## Before opening the PR

- **CI readiness:** `pnpm lint`, `pnpm typecheck`, `pnpm test:scripts`, `pnpm check:private`, and `pnpm check:private --range origin/main..HEAD` all pass on HEAD. Run `pnpm gate` once before opening or updating the PR if you make any further edits.
- **Commit hygiene:** Only `docs/reviews/phon-194/pre-pr-review-2.md` is added by this pass. No scratch files or implementation edits were left in the tree.
- **Likely reviewer asks:** None blocking.

## Verdict

**Ready to open a PR with follow-ups.** Both MEDIUM blockers from `pre-pr-review-1.md` are closed (0 CRITICAL, 0 HIGH, 0 MEDIUM, 1 LOW regression). Finding 1 above (LOW) and review 1's deferred item 3 (LOW) can be addressed in follow-up or folded in before merge without blocking.
