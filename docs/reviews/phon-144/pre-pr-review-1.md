# Pre-PR review: phon#144 Compute wins: fewer test processes, and simulators off after a check

**Branch:** `phon-144-compute-wins` vs `origin/main` (merge-base `9037345`, Merge pull request #141 from nick-vogel/phon-139-alerts-at-night)
**Reviewed at:** HEAD `d13d71b` (phon#144 cap the app's node test processes at two) + 0 files with uncommitted changes, 2 files total, +7 / -3
**Reviewed against:** `nick-vogel/phon#144` (acceptance criteria), `AGENTS.md`, `CLAUDE.md`, `.claude/rules/testing.md`, `.claude/rules/public-repository.md`, `docs/merge-rules.md`, and the global rules in `~/.claude/rules/` and `~/.claude/docs/review/rules/`
**Date:** 2026-12-27
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass

## What was verified and how

| Check                                  | Method                                                                                                                                                                                                           | Result                                                                                                                                                                                                                                                      |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Private terms (commits)                | `pnpm check:private --range origin/main..HEAD`                                                                                                                                                                   | exit 0                                                                                                                                                                                                                                                      |
| Private terms (PR #146 title and body) | `gh pr view 146 --repo nick-vogel/phon --json title,body --jq '"\(.title)\n\n\(.body)"' \| pnpm check:private --stdin`                                                                                           | exit 0                                                                                                                                                                                                                                                      |
| Lint                                   | `pnpm lint` (`biome check .`)                                                                                                                                                                                    | exit 0, 385 files checked                                                                                                                                                                                                                                   |
| Typecheck                              | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                                                                           | pass across all 3 packages (`@phon/api-types`, `@phon/app`, `@phon/server`)                                                                                                                                                                                 |
| App test suite                         | `pnpm --filter @phon/app test` on Node `v26.3.0`                                                                                                                                                                 | pass: 360 `node --test` tests (80 suites, 36 files) and 155 Jest router tests (20 suites)                                                                                                                                                                   |
| Server test suite                      | `pnpm --filter @phon/server test` on Node `v26.3.0`                                                                                                                                                              | pass: 914 Vitest tests (46 files) and 16 `node --test` tests (6 suites, 2 files)                                                                                                                                                                            |
| Root script test suite                 | `pnpm test:scripts`                                                                                                                                                                                              | pass: 173 Vitest tests (12 files)                                                                                                                                                                                                                           |
| Node 24 CI verification                | `gh pr checks 146 --repo nick-vogel/phon` (`.node-version` = `24`)                                                                                                                                               | all required PR checks green (`CI/App tests`, `CI/Server tests`, `CI/Lint, type check and scripts`, `CI/Lint, type check and test`)                                                                                                                         |
| Process concurrency proof              | Temporary sampler outside repo polling `ps -o pid=,ppid=` every 20 ms during `apps/app`'s `node --test` command without vs with `--test-concurrency=2` on a 14-core machine (`os.availableParallelism() === 14`) | without flag: exit 0, `max_procs=14` (1 parent + 13 workers), 360/360 pass, 1049 ms wall; with `--test-concurrency=2`: exit 0, `max_procs=3` (1 parent + 2 workers), 360/360 pass, 3305 ms wall                                                             |
| Node.js flag documentation             | Grounded against `nodejs.org` docs for Node 24 `--test-concurrency`                                                                                                                                              | confirms default is `os.availableParallelism() - 1` when process isolation is enabled, and `--test-concurrency=<n>` caps concurrent test file processes                                                                                                     |
| Whole-surface grep                     | `git grep` across repo for `node.*--test`, `maxWorkers`, `test-concurrency`, `simulator`, `emulator`                                                                                                             | only `apps/app/package.json:8` (36 test files) and `apps/server/package.json:8` (2 test files) invoke `node --test`; `vitest.config.mjs` (`process.env.CI ? 4 : 2`) and `apps/app/jest.config.js` (`maxWorkers: 2`) match `.claude/rules/testing.md` rule 5 |
| Commit metadata and public-repo rules  | `git log -1 --format=fuller HEAD`, em-dash and home-path grep on added lines                                                                                                                                     | GitHub noreply author/committer, zero em-dashes, zero home paths, clean tree                                                                                                                                                                                |
| Phase 4.5 tautology audit              | `git diff --name-status 9037345`                                                                                                                                                                                 | skipped: branch adds or modifies no test files                                                                                                                                                                                                              |

**Overall:** The branch satisfies both acceptance criteria of `phon#144` cleanly and accurately. Adding `--test-concurrency=2` to `apps/app/package.json:8` caps the app's `node --test` run from 14 total processes (13 workers) down to 3 (2 workers) on a 14-core machine while running the exact same 360 tests, and `.claude/rules/testing.md` records both the `--test-concurrency=2` cap (rule 5) and the simulator/emulator shutdown rule (rule 6) with scoped measurements and no public-repo violations. Every local suite and all Node 24 CI checks on PR #146 are green, with zero confirmed defects. Ready to merge (PR #146 is already open) as-is.

## Confirmed Issues

None.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- `apps/server/package.json:8` invokes `node --test 'test/config/*.test.ts' 'test/unit/*.test.ts'` without `--test-concurrency=2`: dismissed because only 2 files currently match those globs (`apps/server/test/config/previews.test.ts` and `apps/server/test/unit/pure.test.ts`), so it already starts at most 2 worker processes on HEAD, and `phon#144` scopes explicitly to the app's `node --test` run.
- `--test-concurrency=2` compatibility across `engines.node` (`>=24 <27`): dismissed because Node.js 24 supports `--test-concurrency=<n>` per `nodejs.org`, CI ran `CI/App tests` green on `.node-version` 24, and local verification ran green on Node `v26.3.0`.
- `--test-concurrency=2` applies in CI as well as locally (unlike `vitest.config.mjs`, which uses `process.env.CI ? 4 : 2`): dismissed because it matches the in-repo precedent of `apps/app/jest.config.js:28` (`maxWorkers: 2` unconditionally), PR #146 explicitly notes that the cap applies in CI too, and the app `node --test` run stays ~3 s.
- `.claude/rules/testing.md:32` bold lead-in says `keep maxWorkers: 2 locally` while the body covers both `maxWorkers: 2` and `--test-concurrency=2`: dismissed because the immediately following sentence names each config file and flag accurately, so no maintainer would make a behavioural mistake from it.
- `.claude/rules/testing.md:39-40` and PR #146 measured claims (`10.7 GB` simulator memory, before/after CPU, memory, processes, and time): dismissed because every figure is scoped to the specific measurement set and date (`measured-claims`), savings are stated with `at most` ceilings, and the process count drop (14 to 3 over 360 tests) was reproduced locally.
- `CLAUDE.md` alongside `AGENTS.md` at repo root: dismissed because `CLAUDE.md` is a single-line `@AGENTS.md` include, not a competing rules file.

## Minor / nits

- If additional test files are later added under `apps/server/test/config/` or `apps/server/test/unit/`, `apps/server/package.json:8` will scale past 2 `node --test` workers unless `--test-concurrency=2` is added there too. Not a defect on HEAD (2 matching files).

## Test quality

Branch adds no tests; Phase 4.5 tautology audit skipped. Existing suites (`apps/app` 360 node + 155 Jest, `apps/server` 914 Vitest + 16 node, root `test:scripts` 173 Vitest) all pass unchanged.

## Before opening the PR

- **CI readiness:** `pnpm check:private --range origin/main..HEAD`, `pnpm check:private --stdin` (on PR #146), `pnpm lint`, `pnpm typecheck`, `pnpm --filter @phon/app test`, `pnpm --filter @phon/server test`, `pnpm test:scripts`, and GitHub Actions CI checks on PR #146 are all green.
- **Commit hygiene:** working tree is clean on `d13d71b` (`phon#144 cap the app's node test processes at two`); author and committer use a GitHub noreply address. Commit this review doc if keeping it on the branch (`phon#144 pre-PR review 1`).
- **Likely reviewer asks:** none beyond confirming the measured numbers in PR #146, which match local reproduction.

## Verdict

**Ready to open a PR as-is** (PR #146 is already open and green). Zero confirmed findings at any severity; nothing blocks the merge.
