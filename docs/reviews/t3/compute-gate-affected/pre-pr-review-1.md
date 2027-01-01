# Pre-PR review: t3/compute-gate-affected Leave out of the gate what a change cannot reach

**Branch:** `t3/compute-gate-affected` vs `origin/main` (merge-base `6d2423a6abcd9cad2b44107d77924a34e7b4877d`, Merge pull request #235 from nick-vogel/t3/history-evals-harness)
**Reviewed at:** HEAD `b204803acb73b51e10dc9f208f5e667021416ce3` (Leave out of the gate what a change cannot reach) + 0 files with uncommitted changes, 0 untracked, 6 files total, +186 / -10
**Reviewed against:** `docs/reviews/t3/compute-gate-affected/brief.md`, `AGENTS.md`, `.claude/rules/`, `docs/merge-rules.md`, the global rules and the reviewer rubric. No issue.
**Date:** 2027-01-01
**Reviewer:** 1 code-review agent + verify pass

## What was verified and how

| Check                                                                            | Method                                                                                                                                                                                                           | Result                                                                                                                                       |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| The server suite reads none of what the gate says it never reads                 | The review agent deleted `apps/app`, `evals`, `scripts`, `docs`, `.claude`, `AGENTS.md`, `CLAUDE.md` and `README.md` in a scratch tree, then ran the suite. The orchestrator searched the imports and file reads | Passed: 1016 vitest and 30 node tests                                                                                                        |
| The app suite reads none of what the gate says it never reads                    | The same, with `apps/app` kept                                                                                                                                                                                   | Passed: 422 node and 288 jest tests. `apps/app/test/notification-channels.test.ts:3` imports server code, so a server change rightly runs it |
| The four left-out script test files need no file of `apps`, `packages` or `docs` | The review agent ran them with those folders deleted                                                                                                                                                             | Passed: 123 tests                                                                                                                            |
| `--exclude=` reaches vitest through `pnpm test:scripts`                          | Ran it with the four options                                                                                                                                                                                     | 12 files ran, 198 tests passed                                                                                                               |
| The four files take most of the suite's time                                     | Each file's time in one whole run, beside other work                                                                                                                                                             | 222 s of 275 s, summed over the files. The comment holds                                                                                     |
| Whole script suite at HEAD                                                       | `pnpm exec vitest run` in a scratch tree                                                                                                                                                                         | 16 files, 321 tests passed                                                                                                                   |
| Kinds of change                                                                  | Scratch repositories, and the review agent's probes of intent to add, `rm --cached`, modes, nested repositories and git's diff settings                                                                          | All seen, except finding 3                                                                                                                   |
| Wrong arguments                                                                  | The review agent ran `--al`, `all`, `-- --all` and `--no-all`                                                                                                                                                    | Each fails before the gate takes its turn                                                                                                    |
| "It passed on `origin/main`"                                                     | `docs/merge-rules.md:10` and `:33-36` (strict mode)                                                                                                                                                              | Supported by the doc. GitHub's live setting was not read                                                                                     |
| The evals' reading of the last line                                              | `evals/history/tasks/commit-a-change/grade.mjs:60` matches `all \d+ checks passed`                                                                                                                               | Still matches, and the new line prints before it                                                                                             |
| The brief's counts                                                               | `checksFor` over the files of the 75 first-parent merges                                                                                                                                                         | 75 and 46 reproduce, but 46 does not count what the sentence says (finding 2)                                                                |
| Would the tests notice a break                                                   | 15 breaks in scratch trees                                                                                                                                                                                       | 6 noticed, 9 not (findings 1 and 4)                                                                                                          |
| New tests against the base                                                       | The branch's test file on `6d2423a`, with a stub that leaves nothing out                                                                                                                                         | 6 new tests fail there, as they should. 5 pass, and each guards against leaving out too much                                                 |
| Lint, type check, both privacy checks                                            | `pnpm lint`, `pnpm typecheck`, `pnpm check:private`, and with `--range origin/main..HEAD`                                                                                                                        | All exit 0. Lint's one warning is in `docs/reviews/phon-192/repro/`, which the branch does not touch                                         |
| Merge with `origin/main` at `8f746bd`                                            | `git merge-tree --write-tree HEAD origin/main`                                                                                                                                                                   | No conflict                                                                                                                                  |
| `pnpm gate` itself, end to end                                                   | Not run: it holds a lock for the whole machine. Each of its checks ran on its own                                                                                                                                | Not run                                                                                                                                      |
| The app and server suites with no folder deleted                                 | Not run. The runs above are the same commit with less on disk                                                                                                                                                    | Not run                                                                                                                                      |

**Overall:** The selection is right: no suite reads anything the gate leaves it out for, and a path the gate does not know runs everything. What is missing is a test of the command itself. `--all`, the selection and the "left out" line can each be broken with every test green. Fix finding 1 before the PR.

## Approach decisions

- The command is tested as a copy in a temporary folder, on any free port, as `scripts/lib/gate.test.mjs` ("the command") already does. The copy becomes a git repository, and a stand-in `pnpm` records what it is asked to run.

## Confirmed Issues

### 1. No test notices when `pnpm gate` ignores `--all`, selects wrongly or hides what it left out — MEDIUM

- **Location:** `scripts/gate.mjs:32-33`, `scripts/lib/gate.test.mjs:246-268`
- **Attribution:** introduced. Both lines are new in `b204803`.
- **Real-world trigger:** a later edit to `scripts/gate.mjs`, such as a new option. The gate then skips the app and server suites, or ignores `--all`, and still ends with "checks passed". CI runs every suite, so nothing red reaches `main`. MEDIUM because these two lines carry three of the brief's criteria and no test runs them to the end.

**Evidence**

```js
const { checks, skipped } = checksFor(values.all ? null : changedPaths(root))
const failed = await runChecks(checks, { print, running, skipped })
```

**Failure mode:** four breaks each left `gate.test.mjs` green: `changedPaths(root)` alone (`--all` ignored), `null` (nothing is ever left out), `[]` (the app and server suites never run), and no `skipped` (the output names nothing). The one test of the command stops at a missing `TMPDIR`, so it never sees which checks ran.

**Recommended fix:** apply the test in `repro/finding-1.patch`. It adds one test and moves the copying into a `beforeEach`:

```bash
git apply docs/reviews/t3/compute-gate-affected/repro/finding-1.patch
```

**Remediation brief**

- **Design intent:** `gate.mjs` takes the machine's turn, asks `changedPaths` what differs from the merge-base, has `checksFor` choose the checks, and runs them. `null` means "run everything", both for `--all` and when git cannot answer.
- **Full surface:** `scripts/lib/gate.test.mjs` only: the imports at lines 1-2 and the `describe('the command')` block at 246-268. `scripts/gate.mjs` does not change.
- **Must preserve:** the test "ends, and frees its turn, when the checks cannot start", with its `expect(onAnyPort).not.toBe(gate)`, which moves into the `beforeEach`. The copy's port stays 0, since this suite also runs inside a gate. The copy's `.gitignore` names `phon-gate-*`: the first run leaves its logs in the copy, and without that line they count as a change, so the second run passes with `--all` broken.
- **Do not touch:** the order in `scripts/gate.mjs`, where the changes are read after the wait.
- **Proof:** `node docs/reviews/t3/compute-gate-affected/repro/gate-mutants.mjs` takes about 30 s. Its four "finding 1" lines say `UNNOTICED` now and `noticed` with the patch, which was run. It exits 1 until finding 4 is closed too.

### 2. The brief counts 46 pull requests where 35 fit its sentence — LOW

- **Location:** `docs/reviews/t3/compute-gate-affected/brief.md:7`
- **Attribution:** introduced, in `b204803`.
- **Real-world trigger:** a reader takes the figure as the share of pull requests that skip a suite. The global rule `measured-claims` covers it. LOW: no behaviour depends on it.

**Evidence:** "of the 75 merged between 2026-12-24 and 2026-12-31, 46 left at least one suite with nothing to check"

**Failure mode:** run over those 75 merges, `checksFor` leaves out something in 46. It leaves out a whole suite in 35 (the server's in 35, the app's in 10). In the other 11 it leaves out only the four script test files, and the other script tests still run.

**Recommended fix**

```diff
-of the 75 merged between 2026-12-24 and 2026-12-31, 46 left at least one suite with nothing to check.
+of the 75 merged between 2026-12-24 and 2026-12-31, 35 could not reach the server's suite, 10 of them not the app's either, and 11 more could not reach four slow files of the script tests.
```

**Remediation brief**

- **Design intent:** the brief stands in for an issue, so its figures are the reason for the change.
- **Full surface:** `brief.md:7`, and the pull request's body if it repeats the figure.
- **Must preserve:** the rest of the paragraph.
- **Do not touch:** the criteria in section 2.
- **Proof:** for each merge in `git log --first-parent --merges --since=2026-12-24T00:00:00 --until=2026-12-31T23:59:59 --format=%H 6d2423a`, pass the paths of `git diff --name-only --no-renames -z <sha>^1 <sha>` to `checksFor`, and count where `checks.server` and `checks.app` are absent.

### 3. A staged change that the working tree no longer shows does not count as changed — LOW

- **Location:** `scripts/lib/gate.mjs:55-59`
- **Attribution:** introduced, in `b204803`.
- **Real-world trigger:** someone stages a server edit, puts the file back without unstaging it, runs the gate and commits. The brief says staged files count. LOW: the suites read the working tree, so running them would not have tested the staged text either, and CI tests the commit.

**Evidence**

```js
...paths('diff', '--name-only', '--no-renames', base),
```

**Failure mode:** in a scratch repository, a server file in state `MM` whose working copy equals the base, and a new one in state `AD`, both gave `changedPaths` = `[]`. The server and app suites were left out, and a commit would carry the change.

**Recommended fix**

```diff
-    return [
-      // Both names of a renamed file.
-      ...paths('diff', '--name-only', '--no-renames', base),
-      ...paths('ls-files', '--others', '--exclude-standard', '--full-name'),
-    ]
+    // Both names of a renamed file.
+    const diff = ['diff', '--name-only', '--no-renames']
+    return [
+      ...new Set([
+        ...paths(...diff, base),
+        ...paths(...diff, '--cached', base),
+        ...paths('ls-files', '--others', '--exclude-standard', '--full-name'),
+      ]),
+    ]
```

The one comment line is the existing one, moved.

**Remediation brief**

- **Design intent:** the list holds every path whose content could differ from the merge-base, in a commit, the index or the working tree. Too many paths only runs more. One too few skips a suite.
- **Full surface:** `scripts/lib/gate.mjs:55-59`, and the test "see each kind of change since the branch left `origin/main`" at `scripts/lib/gate.test.mjs:213-243`. Give it a committed file `put back`, staged with new text and then written back to its first text, and add that name to the expected list.
- **Must preserve:** both names of a rename, `-z` names, the merge-base and not the tip of `origin/main`, and `null` when any git call fails. The `Set` stays: that test compares an exact list, and most paths are in both diffs.
- **Do not touch:** the silent `catch`, per "Reviewed and Dismissed".
- **Proof:** with the test changed first, `pnpm exec vitest run scripts/lib/gate.test.mjs` fails on that test. It passes with the diff. Both were run.

### 4. Four rules of the selection can break with the tests green — LOW

- **Location:** `scripts/lib/gate.test.mjs:177-188`, `:199`
- **Attribution:** introduced, in `b204803`.
- **Real-world trigger:** a later edit to `NEVER_READS`, to the match or to the `--exclude` option. LOW: today's code is right, and CI runs every suite.

**Evidence:** the table's only file at the root is `pnpm-lock.yaml`, and no row has a named folder inside another one. The exclusion is checked with `existsSync(join(REPO_ROOT, ...))`, and `join` swallows a leading slash.

**Failure mode:** these breaks each stayed green: `tsconfig.base.json` named as never read by the server, `patches/` named as never read by the app, `includes` in place of `startsWith`, and `--exclude=/<file>`, which leaves out nothing.

**Recommended fix**

```diff
-import { join } from 'node:path'
+import { join, resolve } from 'node:path'
@@
     ['the app and a file at the root', ['apps/app/src/store.ts', 'pnpm-lock.yaml'], EVERY],
+    ['a setting at the root that the server extends', ['tsconfig.base.json'], EVERY],
+    ['a patch of a package', ['patches/a.patch'], EVERY],
+    ['a folder of the server named like the documents', ['apps/server/docs/a.ts'], EVERY],
@@
-      expect(existsSync(join(REPO_ROOT, option.replace('--exclude=', ''))), option).toBe(true)
+      expect(existsSync(resolve(REPO_ROOT, option.replace('--exclude=', ''))), option).toBe(true)
```

**Remediation brief**

- **Design intent:** a path runs every suite unless a list names it, by a whole file name or by a folder from the root.
- **Full surface:** `scripts/lib/gate.test.mjs` only: the `node:path` import, the table at 177-188 and line 199.
- **Must preserve:** every existing row.
- **Do not touch:** `NEVER_READS` and `IN_SCRATCH_REPOS`, which are right.
- **Proof:** the four "finding 4" lines of `node docs/reviews/t3/compute-gate-affected/repro/gate-mutants.mjs` say `UNNOTICED` now and `noticed` with this change. With finding 1's patch too, the script exits 0, which was run.
- **Left open:** a fifth break stays green with this fix: `scripts/lib/jsonc.test.mjs`, which reads the real `wrangler.jsonc`, added to `IN_SCRATCH_REPOS`. No cheap test tells such a file from the four.

### 5. The output counts the script tests it left out and does not name them — LOW

- **Location:** `scripts/lib/gate.mjs:81`
- **Attribution:** introduced, in `b204803`.
- **Real-world trigger:** any change in `apps/` or `packages/` alone. The line reads `left out, since no change can reach them: server, 4 files of scripts.` The brief says the output names what was left out, and one of the four is in `evals/`.

**Evidence**

```js
skipped.push(`${IN_SCRATCH_REPOS.length} files of scripts`)
```

**Failure mode:** a reader cannot tell which tests did not run without opening `scripts/lib/gate.mjs`.

**Recommended fix**

```diff
-    skipped.push(`${IN_SCRATCH_REPOS.length} files of scripts`)
+    skipped.push(...IN_SCRATCH_REPOS)
```

**Remediation brief**

- **Design intent:** `skipped` holds the names that `runChecks` joins with commas into one line, just before the gate's last line.
- **Full surface:** `scripts/lib/gate.mjs:81`, and the expectation at `scripts/lib/gate.test.mjs:201`, which becomes `['server', ...left.map((option) => option.replace('--exclude=', ''))]`.
- **Must preserve:** the gate's last line, `gate: all <n> checks passed`, which `evals/history/tasks/commit-a-change/grade.mjs:60` reads.
- **Do not touch:** the wording in `runChecks`.
- **Proof:** with the expectation changed first, `pnpm exec vitest run scripts/lib/gate.test.mjs` fails on "leave out script tests by name". It passes with the diff. Both were run.

### 6. Comment hygiene — LOW, aggregated

- `scripts/lib/gate.mjs:158`: "that failed. `checks` maps a name to its command, and `skipped` names what was left out. Answers the names of the checks that failed. When" → the same words, wrapped near 100 columns like the lines around it
- `scripts/lib/gate.mjs:65`: "and a line for each part that is left out" → "and the name of each part that is left out"
- `scripts/gate.mjs:2`: "It leaves out a suite that reads nothing of what changed since `origin/main`" → add "and the slow script tests that a change in a package cannot reach"
- `README.md:21`: "It leaves out a suite that reads nothing of what changed since `origin/main`, and says so" → "It leaves out a suite, and the slow files of the script tests, when they read nothing of what changed since `origin/main`, and says so"
- `.claude/rules/testing.md:39-40`: "leaves out the suites your change cannot reach" → "leaves out the suites and the slow script tests your change cannot reach"

## Needs Further Investigation

None.

## Reviewed and Dismissed

- **A clean tree at `origin/main` leaves out the app and server suites and still says "all 5 checks passed".** It follows from the design: CI passed the same tree, the line before says what was left out, and `--all` runs the rest.
- **Nothing keeps `NEVER_READS` true when a suite starts to read a new folder.** The brief names this risk and accepts it, since CI runs every suite.
- **The fallback does not say why every suite runs when git cannot answer.** The result is the safe one, and the test covers it with no `origin/main`.
- **Ignored, `assume-unchanged` and `skip-worktree` files are not seen.** No commit carries them as changes.
- **A stale `origin/main`.** An older merge-base only makes the list longer.
- **`checksFor(null)` answers the shared `CHECKS` object.** No caller changes it.
- **The newer script tests and `vitest.config.mjs` on `origin/main`.** They still fit: `scripts/vitest-config.test.mjs` is not left out, and the newer `evals/history-runner.test.mjs` still works only in repositories it makes.

## Minor / nits

None beyond finding 6.

## Test quality

Tests added: 11 (a table of 7, and 4 more). Green against the base with a stub: 5, all rows or cases where everything must run, so they guard the other direction and stay. Tautology shapes found: 0. Removal tests: 0. Strengthen per findings 1 and 4.

## Before opening the PR

- **CI readiness:** lint, type check, the script suite and both privacy checks pass.
- **Commit hygiene:** commit this doc and `repro/`. The branch is behind `origin/main`, and it merges without a conflict. Update it before the merge, since strict mode is on.
- **Likely reviewer asks:** a test of `--all`, which finding 1 adds.

## Verdict

**Not ready to open the PR.** The gate is finding 1, a test and no change to the code. Findings 2 to 6 are small, and can land in the same pass or as follow-ups.
