# Pre-PR review: t3/compute-gate-affected Leave out of the gate what a change cannot reach (adversarial)

**Branch:** `t3/compute-gate-affected` vs `main` (merge-base `6d2423a6abcd9cad2b44107d77924a34e7b4877d`, Merge pull request #235 from nick-vogel/t3/history-evals-harness)
**Reviewed at:** HEAD `53fc6aec1dc2e358509997c3806b4e03ed913c55` (t3/compute-gate-affected pre-PR review 2, and the brief's count by suite) + 0 files with uncommitted changes, 10 files total, +671 / −14
**Files:** `.claude/rules/testing.md`, `README.md`, `scripts/gate.mjs`, `scripts/lib/gate.mjs`, `scripts/lib/gate.test.mjs`, and five files under `docs/reviews/t3/compute-gate-affected/`
**Reviewed against:** `docs/reviews/t3/compute-gate-affected/brief.md` and `.claude/rules/`. No issue.
**Date:** 2027-01-01
**Reviewer:** Opus 5.6 (low effort), adversarial pass

The attacks ran before any earlier review was opened. Review 2 and the headings of review 1 were then read for the format of this doc. They already hold breaks 1 and 2 below, as review 1's findings 3 and 5, both still open. Break 2 was seen in this pass's output and rated a break only after that reading. Break 3 is new.

## What was verified and how

| Attack                                                                        | Method                                                                                                                                                                                                                                   | Outcome                                          |
| ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| The server's suite reads a folder on its list                                 | Its whole suite in a scratch tree without `apps/app`, `evals`, `scripts`, `docs`, `.claude` and the three root documents                                                                                                                 | Held: 1016 Worker tests and 30 Node tests passed |
| The app's suite reads a folder on its list                                    | Its whole suite in a scratch tree without `evals`, `scripts`, `docs`, `.claude` and the three root documents                                                                                                                             | Held: 422 Node tests and 288 router tests passed |
| The four script files read `apps/`, `packages/` or `docs/`                    | The four files in a scratch tree without those folders                                                                                                                                                                                   | Held: 123 tests passed                           |
| The `--exclude` options do not reach vitest through `pnpm`, or leave out more | `pnpm test:scripts` with the options that `checksFor` gives, in a scratch tree                                                                                                                                                           | Held: 12 of 16 files ran, 199 tests passed       |
| A kind of change is not seen                                                  | 12 kinds in throwaway repositories, through `changedPaths` and `checksFor`                                                                                                                                                               | Held, but for break 1                            |
| A git setting changes the list                                                | 14 settings, each with an edited file and a new one whose name holds a quote, an accent and a newline                                                                                                                                    | Held                                             |
| Git cannot tell                                                               | No repository, a shallow clone, and the variables of a git hook                                                                                                                                                                          | Held                                             |
| A branch that left another one before its fix                                 | The real command with a fake `pnpm`, with and without `--all`                                                                                                                                                                            | Broke: 3                                         |
| The output names what was left out                                            | The same run                                                                                                                                                                                                                             | Broke: 2                                         |
| Wrong arguments pass silently                                                 | `-- --all`, `--al`, `--all=false`, `--all extra`                                                                                                                                                                                         | Held: each exits 1 with a message                |
| The brief's counts                                                            | `checksFor` on the paths of each pull request merged from 2026-12-24 to 2026-12-31                                                                                                                                                       | Held: 75, 35, 10 and 11                          |
| The branch beside newer changes on `main`                                     | Merged with `origin/main` at `2b2c228` in a scratch tree: the four files in the reduced tree, then the other script files. The app tests that `main` changed, and a sixth of the router tests, at that commit in a tree reduced as above | Held: 127, 207, 49 and 30 tests passed           |

**Overall:** The lists are right: each suite passes without everything the gate says it never reads. Three breaks were proved, all LOW. None can put a red tree on `main`, since CI runs every suite. `pnpm gate` itself was not run for real, because it holds a lock for the whole machine. Its command ran with a fake `pnpm` on another port.

## Confirmed Issues

One patch, `docs/reviews/t3/compute-gate-affected/repro/adversarial-3.patch`, holds the three fixes and their tests. In a scratch tree of HEAD, `scripts/lib/gate.test.mjs` passes with it (35 tests). With the patch's tests on today's code, 3 of the 35 fail, one per break.

### 1. A staged change that the file on disk no longer shows does not count as changed — LOW

- **Location:** `scripts/lib/gate.mjs:55-59`
- **Attribution:** introduced, in `b204803`. The base has no `changedPaths`.
- **Real-world trigger:** someone stages a server edit, puts the file back without unstaging it, runs the gate and commits. LOW: the suites read the files on disk, so `--all` passes there too. What breaks is the brief's criterion that staged files count as changed.

**Evidence**

```js
      ...paths('diff', '--name-only', '--no-renames', base),
      ...paths('ls-files', '--others', '--exclude-standard', '--full-name'),
```

**Failure mode**: `git diff <base>` compares the base with the disk and never with the index. With a broken server file staged and the good one on disk, the gate left out the server and the app and said `all 5 checks passed`. A committed change that is put back on disk is missed in the same way.

**Recommended fix**

```diff
-      ...paths('diff', '--name-only', '--no-renames', base),
-      ...paths('ls-files', '--others', '--exclude-standard', '--full-name'),
+      ...new Set([
+        ...paths('diff', '--name-only', '--no-renames', base),
+        ...paths('diff', '--cached', '--name-only', '--no-renames', base),
+        ...paths('ls-files', '--others', '--exclude-standard', '--full-name'),
+      ]),
```

**Remediation brief**

- **Design intent:** the list holds every path that differs from the base in a commit, in the index or on disk. A path too many only runs a suite too many.
- **Full surface:** `scripts/lib/gate.mjs:55-59`, and the test "see each kind of change since the branch left `origin/main`" at `scripts/lib/gate.test.mjs:213`.
- **Must preserve:** both names of a rename, `-z` names, and `null` when any git call fails. The `Set` keeps one entry per path, which that test compares.
- **Limit of the fix:** the suite then runs, on the files on disk. It still does not test the staged content.
- **Do not touch:** the order in `scripts/gate.mjs`, which reads the changes after the wait.
- **Proof:** `node docs/reviews/t3/compute-gate-affected/repro/adversarial-3.mjs`. Line 1 says `BROKE` now and `HELD` with the patch.

### 2. The output counts the script files it left out and does not name them — LOW

- **Location:** `scripts/lib/gate.mjs:81`
- **Attribution:** introduced, in `b204803`.
- **Real-world trigger:** every gate on a change in `apps/`, `packages/` or `docs/` alone. LOW: the reader knows that something was left out and how to run it, and not which files.

**Evidence**

```js
skipped.push(`${IN_SCRATCH_REPOS.length} files of scripts`)
```

**Failure mode**: the line reads `left out, since no change can reach them: server, 4 files of scripts. --all runs them too.` The brief says that the output names what was left out.

**Recommended fix**

```diff
-    skipped.push(`${IN_SCRATCH_REPOS.length} files of scripts`)
+    skipped.push(...IN_SCRATCH_REPOS)
```

**Remediation brief**

- **Design intent:** `skipped` is only printed, by `runChecks`, and chooses nothing.
- **Full surface:** `scripts/lib/gate.mjs:81`, and the expectation at `scripts/lib/gate.test.mjs:201`.
- **Must preserve:** `gate: all <n> checks passed` stays the last line. `evals/history/tasks/commit-a-change/grade.mjs` reads it, and the left-out line must not start with `gate: `. The suites stay first in the line, as the test of the command expects.
- **Do not touch:** the `--exclude` options, which are right.
- **Proof:** the command of break 1. Line 2 says `BROKE` now and `HELD` with the patch.

### 3. A branch that left another branch at a red commit gets a pass that `--all` does not — LOW

- **Location:** `scripts/lib/gate.mjs:54`, and the reason given for it at `scripts/lib/gate.mjs:21-22`
- **Attribution:** introduced, in `b204803`. The gate at the base ran every suite.
- **Real-world trigger:** work starts on top of an unfinished branch, at a commit where the server's suite is red. The lower branch is then fixed and merged, and the upper one changes only the app. No case of this is known in this repository. LOW: strict mode makes the upper branch take in `main`, and the fix with it, before it merges. In the repro every suite passes after that.

**Evidence**

```js
const base = git('merge-base', 'origin/main', 'HEAD').trim()
```

**Failure mode**: pull requests land by merge commits, so `main` also holds each commit inside a merged branch. The merge-base is then the red commit, which CI never passed, and the comment's reason ("it passed on `origin/main`") does not hold. On one and the same tree, `pnpm gate` said `all 6 checks passed` and exited 0, and `pnpm gate --all` said `FAILED server` and exited 1.

**Recommended fix**: count from the newest commit on the first-parent line of `origin/main` that HEAD holds. Each of those is a tree that CI passed.

```diff
-    const base = git('merge-base', 'origin/main', 'HEAD').trim()
+    const notHere = git('rev-list', '--first-parent', 'origin/main', '^HEAD').trim()
+    const base = notHere === '' ? 'origin/main' : `${notHere.split('\n').at(-1)}^`
```

**Remediation brief**

- **Design intent:** leaving a suite out is safe only when it passed on the base and nothing it reads changed since. The ruleset on `main` makes the first part true of first-parent commits alone (`docs/merge-rules.md`).
- **Full surface:** `scripts/lib/gate.mjs:54`, and a new test in `scripts/lib/gate.test.mjs` before `describe('the command')` at line 246. The patch holds it. With this fix, the comment at lines 21-22 is true as written.
- **Must preserve:** what `main` gained after the branch left it does not count as changed, which the test at line 213 holds. A missing `origin/main` gives `null`. So does a cut or unrelated history, where the `^` has no commit to name.
- **Accepted cost:** a branch that goes on after its own merge counts its merged changes again, and runs their suites, until it takes in `main`.
- **Do not touch:** the `private commits` check, whose range `origin/main..HEAD` is right.
- **Proof:** the command of break 1. Line 3 says `BROKE` now and `HELD` with the patch.

## Reviewed and Dismissed

- held: the server's suite reads something on its list. Its whole suite passed without those folders and files.
- held: the app's suite reads something on its list. Its whole suite passed without those folders and files.
- held: the four script files read the real `apps/`, `packages/` or `docs/`. They passed without them.
- held: the `--exclude` options get lost on the way, or leave out other files. The 12 other files ran, and only those.
- held: a deleted, renamed, moved, untracked, mode-only, linked, half-added (`git add -N`), nested or conflicted file is missed. Each was listed.
- held: a git setting, such as `diff.relative`, `color.ui=always`, `core.fsmonitor` or `status.showUntrackedFiles=no`, hides or changes a path. None of the 14 did.
- held: a git that cannot answer leaves a suite out. No repository and a shallow clone gave `null`, which runs everything, and a git hook's variables changed nothing.
- held: a wrong argument runs a smaller gate in silence. Each of the four exits 1 with a message.
- held: the brief's counts are wrong. 75, 35, 10 and 11 came out the same.
- held: what `main` gained since makes a list wrong. The checks in the table's last row passed.
- cleared: the evals misread the new output. `evals/history/tasks/commit-a-change/grade.mjs:60` takes any number of checks, and only lines that start with `gate: `.
- cleared: a file edited while the checks run. `scripts/gate.mjs:31-32` reads the changes after the wait, and an edit after that could slip past the gate at the base too.
- cleared: lint, the type check or a privacy check gets left out. `scripts/lib/gate.mjs:26-29` and `:74-82` can remove only `server` and `app`, and shorten `scripts`.
- not run: two real gates at once on the machine's port. `takeTurn` did not change, and a real gate holds up every other worktree.

## Verdict

**No break blocks the merge.** Three LOW breaks, each a follow-up, with one tested patch for all three. No break is MEDIUM or higher.
