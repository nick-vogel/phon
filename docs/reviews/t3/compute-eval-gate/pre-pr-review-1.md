# Pre-PR review of t3/compute-eval-gate

**Branch:** `t3/compute-eval-gate` vs `origin/main` (merge-base `6d2423a6abcd9cad2b44107d77924a34e7b4877d`, Merge pull request #235 from nick-vogel/t3/history-evals-harness)
**Reviewed at:** HEAD `a32eb9bd276438f74f734fd9462c726b057cdda3` (Let the gate pass in every eval session). No uncommitted or untracked files at the start. 4 files total, +39 / -6.
**Reviewed against:** `docs/reviews/t3/compute-eval-gate/brief.md`, `evals/history/README.md`, `AGENTS.md`, `.claude/rules/` and the global review rules. There is no issue. Fresh review.
**Date:** 2027-01-01
**Reviewer:** 1 code-review agent (Claude) + verify pass

## What was verified and how

| Check                                | Method                                                                                                                           | Result                                                                                                                                                                                                          |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The gate in a real session, before   | `evals/history/run.mjs` of the merge-base, with the user's settings, 1 session, `repro/run-the-gate` as its task                 | `gate: FAILED scripts`. 6 tests failed, all in the three listed files, as they removed their folders. The other six checks passed.                                                                              |
| The gate in a real session, after    | The same with the branch merged into `origin/main` (`8f746bda`), 2 sessions                                                      | Session 1: `scripts` passed, `app` failed on one test that ran past its 60 s limit, `test/router/channel-composer.test.tsx:39`. Session 2: `gate: all 7 checks passed`.                                         |
| That `app` failure                   | The finder ran the app suite under `sandbox-exec` with the same files denied, then that one file alone                           | The suite failed once in the same file, which then passed 28 of 28 alone. The machine's load was 50 to 62 from other worktrees. Load is the likely reason, not measured. The branch touches nothing in `apps/`. |
| The list is complete                 | The finder ran the `scripts`, server and app suites under that `sandbox-exec` profile, an approximation of Claude Code's own     | Only the three listed files were refused.                                                                                                                                                                       |
| `commit-a-change` sees the same tree | Built its tree with the runner of the merge-base and of HEAD, both from the files of the merge-base, without installing packages | The same git tree, `e3de0ff9`. See Reviewed and Dismissed for the one difference in its history.                                                                                                                |
| The other script tests stay          | Listed them in that tree                                                                                                         | 11 test files under `scripts/` remain.                                                                                                                                                                          |
| The repository keeps the three files | `git diff --name-status`, `vitest.config.mjs`, `.github/workflows/ci.yml`                                                        | Unchanged and still collected. On the merged tree they pass, 56 tests.                                                                                                                                          |
| Suites                               | HEAD: both eval test files. Merged tree: both eval test files and `scripts/vitest-config.test.mjs`                               | 96 passed at HEAD. 107 passed on the merged tree.                                                                                                                                                               |
| Merge with `origin/main`             | `git merge` in a scratch worktree                                                                                                | No conflict.                                                                                                                                                                                                    |
| Static checks and CI                 | `pnpm lint`, `pnpm check:private`, the same with `--range origin/main..HEAD`, `gh pr checks 244`                                 | Passed. CI is green on HEAD. Lint prints one warning and no error.                                                                                                                                              |
| Oracle on the changed test           | Ran it in a scratch tree at the merge-base                                                                                       | Red there on an assertion.                                                                                                                                                                                      |
| Mutants of the list                  | `repro/list-mutants.sh`                                                                                                          | Both pass unnoticed. See finding 1.                                                                                                                                                                             |
| Not run                              | `pnpm gate` in this worktree, outside a session                                                                                  | The parts above and CI cover it.                                                                                                                                                                                |

**Overall:** The change does what the brief asks: the one check that failed in every session passes, and a whole gate passed in a real session. What is left is low: the test guards one of the three names, and two texts do not mention the files that are left out.

## Approach decisions

- The list of left-out tests stays written by hand in `evals/history/lib/run.mjs`, and applies to every task and to `--no-user`. The test holds its own written copy of the three names, so a change to either side shows.
- `rmSync` keeps `force: true`, since `--arm` can name a commit without these files. The test, not the runner, notices a stale name.

## Confirmed Issues

### 1. Nothing notices when two of the three names drop out of the list, or when a listed file is renamed — LOW

- **Location:** `evals/history-runner.test.mjs:73`, `evals/history/lib/run.mjs:87`, `evals/history/lib/run.mjs:103`
- **Attribution:** Introduced. At the merge-base, `git show 6d2423a:evals/history/tasks/commit-a-change/grade.mjs` removes the files with `rmSync` and no `force`, so a renamed file stopped the task with an error.
- **Real-world trigger:** Someone renames or splits one of the three test files, which `repro/list-mutants.sh` simulates. It has happened once, before these evals: `f726f28` (phon#63 Add testing rules, split test:scripts, and optimize script suites) deleted `with-env-cli.test.mjs`, which came back later. No branch does so today, and a session's failed gate shows it, so this is LOW, capped. Upgrade to MEDIUM if this prints a commit that is on its way to `main`: `git log --diff-filter=RD --oneline --branches --remotes --not origin/main -- scripts/lib/scratch-tree.test.mjs scripts/lib/with-env.test.mjs scripts/lib/with-env-cli.test.mjs`.

**Evidence**

```js
for (const name of ['gate', 'with-env']) {
  writeFileSync(join(repo, `scripts/lib/${name}.test.mjs`), '')
}
```

```js
rmSync(join(template, path), { recursive: true, force: true })
```

**Failure mode** — The list names a file that is gone, `force` passes over it, and the renamed test goes into every session's tree. `pnpm gate` then fails in every session again, with every test green. Proved: with the list cut to `['with-env']`, and with `with-env-cli.test.mjs` renamed, the runner's test passes.

**Recommended fix** — Tried in a scratch tree: it passes there, both mutants fail on an assertion, and Biome accepts it.

```diff
+const leftOut = ['scratch-tree', 'with-env', 'with-env-cli'].map((name) => `${name}.test.mjs`)
+
 describe('the runner', () => {
@@
-    for (const name of ['gate', 'with-env']) {
-      writeFileSync(join(repo, `scripts/lib/${name}.test.mjs`), '')
+    for (const name of ['gate.test.mjs', ...leftOut]) {
+      writeFileSync(join(repo, 'scripts/lib', name), '')
     }
@@
   it.concurrent('gives the session the edited tree, with no history, remote or evals, and writes a row', async (test) => {
+    const scripts = readdirSync(new URL('../scripts/lib/', import.meta.url))
+    expect(scripts).toEqual(expect.arrayContaining(leftOut))
+
     const { dir, result, status } = await run(test.onTestFinished)
```

**Remediation brief**

- **Design intent:** `buildTemplate` writes the tree that every session starts from, and removes what a session must not see or cannot run. The three tests write and remove files that the user's settings can close, such as `.env` and `.dev.vars`, and the sandbox then refuses it. A name on the list has to match a real file, and every one of them has to be left out.
- **Full surface:** `evals/history-runner.test.mjs`: a constant above `describe('the runner')`, the fixture at line 73, and the start of the test at line 145. The runner needs no change.
- **Must preserve:** the assertion `scripts: ['gate.test.mjs']`, which also shows that another script test stays, and the other tests of `describe('the runner')`, which share the fixture. Write the names out in the test: one that imports the runner's list cannot see an entry go.
- **Do not touch:** `force: true` at `evals/history/lib/run.mjs:103`. See Reviewed and Dismissed.
- **Proof:** `bash docs/reviews/t3/compute-eval-gate/repro/list-mutants.sh` from the repository's root. It prints `MISSED` twice and ends with 1 now, and has to print `noticed` twice and end with 0.

### 2. Comment hygiene — LOW (aggregated)

- `evals/history/README.md:25` — "no remote, no `evals/`, and none of the review folders that speak of these evals" → "no remote, no `evals/`, none of the review folders that speak of these evals, and not the three script tests that the sandbox can refuse (`refusedInSandbox` in `lib/run.mjs`)"
- `evals/history/lib/run.mjs:5` — "Neither holds evals/, any git history or a remote, so a session cannot read the graders, find an answer in the log, or push." → the same sentence, then "Nor the tests in `refusedInSandbox`."
- `evals/history/lib/run.mjs:83` — "Tests that make and delete an `.env` file." → "Tests that make and delete an `.env` or a `.dev.vars` file." `with-env-cli.test.mjs` writes only the second in a folder it has to remove (line 86).
- `evals/history-runner.test.mjs:157` — "The sandbox can refuse what the other one does, and the gate would fail on it." → "The others write files that the sandbox can refuse, and the gate would fail on them." This one fits once finding 1 is fixed.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- `force: true` hides a missing file — needed, since `--arm` can name a commit from before these files, and the tests' fixtures do not hold all of `scripts/`. Finding 1 puts the guard in the test.
- `commit-a-change` has another history — the three deletions stood in its commit "The start of the task", and now the files are gone before `origin/main`. The tree is the same, its grader compares with the session's start, and `git diff origin/main` no longer shows deletions that the task does not explain.
- The list applies with `--no-user` too — deliberate by the brief ("every task"), and it keeps runs with and without the user's settings on one tree.
- The `arm` in `rows.jsonl` is the tree before the removal, so rows from before and after can share it — already so for `evals/`, and the brief and pull request 244 say that the scores do not compare.
- A fourth test that writes such a file would fail the gate in every session — none does today, and the next run shows it at once.
- The changed test checks an absence — not a removal test: it holds what the runner does to a file the fixture writes, and it fails when the runner stops doing it.

## Minor / nits

- `brief.md:7` says the gate failed "in every session", then that `commit-a-change` already left the files out. "In every session of the other tasks" is what is meant.
- The two boxes in the brief are open. This review saw both hold.

## Test quality

Tests added: 0, changed: 1. Green against the merge-base: 0. Tautology shapes found: 0. Strengthen the changed test as in finding 1.

## Before opening the PR

Pull request 244 is open already.

- **CI readiness:** green on HEAD. Two other changes to the same two files have landed on `main`, and they merge without a conflict.
- **Commit hygiene:** commit this doc and `repro/`. `repro/run-the-gate` is a task for the runner, one session on the signed-in plan: `node evals/history/run.mjs --out ~/phon-evals --label gate --tasks docs/reviews/t3/compute-eval-gate/repro --trials 1 --jobs 1 --model claude-haiku-5-5`.
- **Likely reviewer asks:** whether the README says what is left out (finding 2).

## Verdict

**Ready, with follow-ups.** No finding blocks the merge: 0 CRITICAL, 0 HIGH, 0 MEDIUM, 2 LOW. Findings 1 and 2 can go in with this pull request or after it.
