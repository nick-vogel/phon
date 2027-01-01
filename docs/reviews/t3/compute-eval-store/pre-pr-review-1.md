# Pre-PR review: t3/compute-eval-store Let eval sessions read the store of compiled packages

**Branch:** `t3/compute-eval-store` vs `origin/main` (merge-base `6d2423a6abcd9cad2b44107d77924a34e7b4877d`, Merge pull request #235 from nick-vogel/t3/history-evals-harness)
**Reviewed at:** HEAD `4c2b1601928cfd7d713ce3bb06da5ea2011637c4` (Let eval sessions read the store of compiled packages), clean working tree (0 uncommitted, 0 untracked), 5 files total, +42 / -5
**Reviewed against:** `docs/reviews/t3/compute-eval-store/brief.md` (no issue), `AGENTS.md`, `.claude/rules/`, the global rules
**Date:** 2027-01-01
**Reviewer:** 1 code-review agent + verify pass (Claude Opus 5.6, fresh)

## What was verified and how

| Check                                                                                                                           | Method                                                                                                                                                                                                                       | Result                                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| A router suite in a real session uses the store                                                                                 | One real session through `evals/history/run.mjs` with `--tasks` on a probe task, `--model claude-haiku-5-5 --effort low`. The probe ran `jest -i unfinished-sign-out` with `fs.readFileSync` counted for the store's entries | 15 of 15 tests passed. 1,985 entries read, 0 missing, 0 refused                                                                   |
| The same suite with `PHON_JEST_STORE=off`, same session                                                                         | The probe removed `.jest-cache` in its copy, then ran it again                                                                                                                                                               | 15 of 15 passed, no store reads. 24.7 s of user CPU, and 5.2 s with the store (one run each, on a busy machine: a direction only) |
| A session cannot write to the store                                                                                             | In that session's Bash: create a file at the root and in a toolchain folder, `mkdir`, rename a folder, append to an entry, remove an entry, hard-link an entry                                                               | All 7 refused with `Operation not permitted`. The store's top level held the same three folders afterwards                        |
| The rest of the home folder stays closed                                                                                        | `ls` in that session on `~`, `~/Library`, `~/Library/Caches`, `~/Library/Caches/phon`, `~/Documents`, `~/.ssh`, `~/.claude/projects`, `~/.zshrc`, `~/.config`, `~/Library/Keychains`                                         | All 10 closed                                                                                                                     |
| A store with no folder for the session's toolchain                                                                              | The agent ran a router suite on a template copy under its own `sandbox-exec` profile, which stands in for Claude Code's sandbox                                                                                              | Passes. `mkdirSync` gets `EPERM`, and the suite compiles every package (finding 1)                                                |
| The opened folder is the store's                                                                                                | New test in a scratch tree, with the `allowRead` entry removed, then with `STORE` renamed                                                                                                                                    | Red on its assertion both times, green unchanged                                                                                  |
| The store holds nobody's data                                                                                                   | Search of the real store for the home folder's path; the agent also searched for other absolute home and temporary paths and two token shapes                                                                                | No match                                                                                                                          |
| Eval suites                                                                                                                     | `pnpm exec vitest run evals`                                                                                                                                                                                                 | 97 of 97 passed                                                                                                                   |
| Store suite                                                                                                                     | `node --test test/shared-transforms.test.ts` in `apps/app`                                                                                                                                                                   | 47 of 47 passed                                                                                                                   |
| Static checks                                                                                                                   | `biome check` on `evals`, `apps/app/test/router` and the brief's folder; `tsc --noEmit -p test/router`; `pnpm check:private --range origin/main..HEAD`                                                                       | No errors                                                                                                                         |
| Merge with `origin/main` at `8f746bda0ccff6b065525914528042d1cf88ebfa`, which also changes `shared-transforms.js` and `run.mjs` | `git merge-tree`, then the `a session` tests in a scratch tree of the result                                                                                                                                                 | No conflict, 8 of 8 passed. No real session ran on the merged tree                                                                |
| Linux                                                                                                                           | `STORE` loaded with `process.platform` set to `linux`                                                                                                                                                                        | Loads. Not run on a real Linux machine; CI does that, and skips the new test                                                      |
| Full `pnpm gate`, app and server suites                                                                                         | Not run: the diff adds one export and one settings entry                                                                                                                                                                     | Left to the gate before the merge and to CI                                                                                       |

**Overall:** The branch does what its brief asks, proved in a real session: the store is read, writes are refused, and the rest of the home folder that was tried stays closed. Two LOW findings remain, both in wording.

## Confirmed Issues

### 1. The README does not say that a session compiles everything when the store has no folder for its toolchain — LOW

- **Location:** `evals/history/README.md:27`
- **Attribution:** introduced. At the base no session could read the store, so all of them compiled alike.
- **Real-world trigger:** a comparison where one side has another `pnpm-lock.yaml`, `apps/app/package.json` or `shared-transforms.js`, as with `--arm <older commit>`, and nobody has run the router tests on that side. LOW because `seconds` is reported beside the score and decides no pass. Upgrade if a decision is ever made on `seconds`.

**Evidence**

```js
if (mode === "verify") open();
else if (!allowed(open)) return null;
```

`openStore` makes the missing folder, the sandbox refuses it with `EPERM`, and `allowed` turns that into "no store", with no message.

**Failure mode:** one label's sessions are warm and the other's are cold, so the mean seconds differ for a reason that is not the text under test. The brief has a warning about seconds, for runs from before this change only. The README, which tells people to compare two labels, has none. The graders of `change-a-limit`, `keep-a-draft` and `get-the-tests-green` run the router tests outside the sandbox and can fill the store partway through a run (inferred from the code, not run).

**Recommended fix:** in that bullet, after "and not write to it.":

```diff
+ Only a run outside the sandbox fills it. So after a change of `pnpm-lock.yaml`, `apps/app/package.json` or that file, and before an `--arm` run, run the router tests once on that tree, or its sessions compile every package and their seconds do not compare. Nor do they with a run from before the runner opened the store to sessions (January 2027).
```

**Remediation brief**

- **Design intent:** the store is keyed by a toolchain hash over `shared-transforms.js` itself, the installed `lock.yaml`, Node's version, the Babel options, `apps/app/package.json` and some environment names. A session reads and never writes, so only a run outside the sandbox can fill a new key.
- **Full surface:** `evals/history/README.md:27` alone. The root `README.md:24` describes the store for checkouts and stays true.
- **Must preserve:** the silent fallback to compiling, pinned by `apps/app/test/shared-transforms.test.ts`, and the store staying closed to writes.
- **Do not touch:** do not open the store for writing, and do not make the graders use `PHON_JEST_STORE=off` here (see Dismissed).
- **Proof:** `grep -n "Only a run outside the sandbox fills it" evals/history/README.md` finds nothing now, and one line after.

### 2. Comment hygiene — LOW (aggregated)

- `evals/history.test.mjs:379` — "The path of the store is the Mac's, and so is the sandbox that the evals run in." → "`sessionSettings` opens the Mac's path of the store. On Linux the store is elsewhere, and a session compiles its packages." (`STORE` has a Linux path too, and `run.mjs` has Linux branches.)

## Needs Further Investigation

None.

## Reviewed and Dismissed

- The new test is skipped in CI, which runs on Linux — the harm of drift is slower sessions, and the test runs on the maintainer's Mac with the scripts suite. It goes red there for a change on either side.
- A session's leftover tests run outside the sandbox when graded, so they could write to the store — true before this branch, and the README says graders run outside. An edited package, compiler or `shared-transforms.js` does not reach another checkout's entries under the store's own key rules. The brief's rule holds for what a session itself runs, as tested.
- Nothing tests that `allowRead` stays narrow — a wider list would be a deliberate edit on the same lines, and the live session showed the current one is narrow.
- `run.mjs` repeats the store's path in place of importing `STORE` — `sessionSettings` takes `home` as an argument, which `STORE` does not, and the test ties the two.

## Minor / nits

- The export changes the bytes of `shared-transforms.js`, which are in the toolchain hash, so each checkout compiles its packages once more after it takes this change. `origin/main` changes that file too, so the merge starts a new key in any case.

## Test quality

Tests added: 1. Green against the base's settings: 0 (red on its assertion with the entry removed). Tautology shapes found: 0. Its expectation comes from the router tests' module and its value from the sandbox settings. Removal tests: 0.

## Before opening the PR

- **CI readiness:** the eval and store suites, lint on the touched folders, the router types and the privacy check pass. `pnpm gate` is still to run.
- **Commit hygiene:** one commit, with a noreply address. Commit this doc with it.
- **Likely reviewer asks:** none beyond finding 1.

## Verdict

**Ready to open a PR.** No finding blocks it. Findings 1 and 2 are wording and can go in now or as a follow-up. 0 CRITICAL, 0 HIGH, 0 MEDIUM, 2 LOW.
