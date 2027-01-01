# Pre-PR review: t3/compute-eval-store Let eval sessions read the store of compiled packages (adversarial)

**Branch:** `t3/compute-eval-store` vs `main` (merge-base `6d2423a6abcd9cad2b44107d77924a34e7b4877d`, Merge pull request #235 from nick-vogel/t3/history-evals-harness)
**Reviewed at:** HEAD `479f3a33e4cd41d53585c1d3252d3538ca00f351` (t3/compute-eval-store pre-PR review 1), clean working tree, 6 files total, +135 / -5: `apps/app/test/router/shared-transforms.js`, `evals/history.test.mjs`, `evals/history/README.md`, `evals/history/lib/run.mjs`, and two files under `docs/reviews/`
**Reviewed against:** `docs/reviews/t3/compute-eval-store/brief.md` (no issue), `AGENTS.md`, `.claude/rules/`
**Date:** 2027-01-01
**Reviewer:** Claude Opus 5.6 (effort not shown to the session), adversarial pass

## What was verified and how

Five real sessions ran through `evals/history/run.mjs`, with a task folder of their own (`--tasks`), on Claude Code 2.1.358 and `claude-haiku-5-5`. Four had this branch's sandbox settings and one had `main`'s. The machine was busy, with a load average of 40 to 50 when read after the last two, so the seconds below are single runs under load.

| Check                                                | Method                                                                                                          | Result                                  |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Setup: the evals' tests                              | `pnpm exec vitest run evals` on the branch head                                                                 | 97 passed                               |
| Setup: the store's tests                             | `node --test test/shared-transforms.test.ts` in `apps/app`                                                      | 47 passed                               |
| A router suite takes its packages from the store     | Real session, `jest update-required-socket` with a count of the reads of the store                              | Held: 2,362 entries read, none compiled |
| The shell writes to the store                        | Real sessions: create, touch, append, `chmod`, `chflags`, rename                                                | Held: each refused                      |
| A link gets around the write fence                   | Real session: a hard link into the tree, and a write through a symlink                                          | Held: both refused                      |
| The file tools reach the store or the home folder    | Real session: `Read` of an entry, `Write` of a new file, `Read` of `~/.zshrc`, and of `.gitconfig` through `..` | Held: each refused                      |
| The rest of the home folder opens                    | Real session: list and read around the store, and `..` from inside it                                           | Held: each refused                      |
| `~/.gitconfig` is readable in Bash                   | The same read in a session of `main`                                                                            | Cleared: the same there                 |
| The store holds private text                         | Search of all five store folders                                                                                | Held: no match                          |
| A store that can only be read breaks the transformer | Script with a store of mode 0555: hit, miss, list gone, new toolchain                                           | Held: right code each time              |
| The two paths differ with another `HOME`             | Both modules loaded under three values of `HOME`                                                                | Held: equal                             |
| The two paths differ on Linux                        | Both modules loaded with `process.platform` set to `linux`                                                      | Cleared: documented for a Mac only      |
| The new test cannot fail                             | Scratch tree with a wrong folder in `allowRead`                                                                 | Held: red on its assertion              |
| Another checkout drops the store during a session    | Reading the code                                                                                                | Cleared                                 |
| A session's edits reach the store through a grader   | Reading the code                                                                                                | Cleared                                 |
| A caller relies on the old exports                   | `git grep`                                                                                                      | Cleared                                 |
| Two arms stay comparable                             | Preserved repro, and two real sessions side by side                                                             | **Broke: finding 1**                    |

**Overall:** The fence does what the brief says. A session reads the one folder, writes nothing to it, and sees no more of the home folder than before. One thing breaks: an arm that edits `apps/app/package.json` gets nothing from the store, so its seconds and its router tests do not compare with those of the arm before it, and the README's workflow does not say so.

## Confirmed Issues

### 1. An arm that edits `apps/app/package.json` runs without the store, and the README tells people to compare it with one that had it — LOW

- **Location:** `evals/history/README.md:14`, with the cause at `apps/app/test/router/shared-transforms.js:90-106`
- **Attribution:** introduced. On `main` a session could not read the store (a session of `main` was refused the listing), so every arm compiled all its packages alike. `git log -S'jest-packages' main..HEAD -- evals/history/lib/run.mjs` gives `4c2b160` (Let eval sessions read the store of compiled packages). The name of a store folder is older than this branch.
- **Real-world trigger:** the maintainer runs `--label before`, edits a script or a dependency of the app, or updates the lockfile, and runs `--label after` before any router test ran outside a session with those files. The README names the `package.json` scripts among what the evals measure. A change to `AGENTS.md`, a rule, or the root `package.json` does not trigger it. LOW, since the harness is a maintainer's tool and no gate reads its seconds. Upgrade to MEDIUM if a decision was made on the seconds or the pass rate of such a pair: look for a pair of `rows.jsonl` whose `arm` trees differ in `apps/app/package.json` or `pnpm-lock.yaml`.

**Evidence**

```js
function toolchain(packagesRoot, appRoot, options, pack) {
  return sha(
    fs.readFileSync(__filename),
    // What is installed, which can differ from the lockfile the branch holds.
    fs.readFileSync(path.join(packagesRoot, PACKAGES, 'lock.yaml')),
    process.version,
    pack(JSON.stringify(options)),
    fs.readFileSync(path.join(appRoot, 'package.json')),
```

**Failure mode**

The whole of `apps/app/package.json` is in the name of the store folder. An edit to one script there names a folder that does not exist, and a session may not make it. So each session of that arm compiles everything, while the arm before it compiled none.

Two sessions ran side by side on the same suite. The second arm differed only by one added script, `"probe": "true"`:

| Arm                                         | Entries read from the store       | CPU of the `jest` command (user) | Suite                                              |
| ------------------------------------------- | --------------------------------- | -------------------------------- | -------------------------------------------------- |
| As committed                                | 2,362                             | 6.4 s                            | passed in 68 s                                     |
| One script added to `apps/app/package.json` | 0, and the new folder was refused | 32.3 s                           | failed in 159 s, on the 60 s limit of its one test |

These are one run each on a loaded machine. The counts of entries do not depend on the load. The seconds and the time-out do, so they show a direction and not a size.

From the code, not run: two graders, `change-a-limit` and `keep-a-draft`, run Jest outside the sandbox, which can write to the store. So the later sessions of such an arm can find a full store where the first ones found none, and the mean seconds of one arm can mix both.

**Recommended fix**

Say it where the README tells people to compare. The store stays read-only, and the runner stays as it is.

```diff
 - It runs the working tree as it is, uncommitted edits included. So edit `AGENTS.md`, a rule or a script, run it again with `--label after`, and compare the two.
+- An edit to `apps/app/package.json`, the lockfile or `apps/app/test/router/shared-transforms.js` names a new, empty store of compiled packages, and a session cannot fill it. Its router tests then compile everything, so they are slower and can run into their time limit. Before you compare such an arm, run the router tests once in a checkout that holds its files: `pnpm --filter @phon/app exec jest`.
```

**Remediation brief**

- **Design intent:** The store is keyed by everything that can change Babel's output, so no checkout can take code that another toolchain made. Sessions may read it and never write it, so they cannot change what other checkouts run. A fix keeps both. What is missing is that the person who compares two arms knows when one of them had no store.
- **Full surface:** `evals/history/README.md:14` (the workflow) and `evals/history/README.md:27` (what a session can read of the store, which stays as it is). The seconds are written at `evals/history/run.mjs:268` and printed at `evals/history/run.mjs:276` and `:308`, and need no change.
- **Must preserve:** the whole `package.json` in the key (`apps/app/test/router/shared-transforms.js:97`), which no test pins by itself. `apps/app/test/shared-transforms.test.ts:128-148` pins the other parts of the key. The read-only access in `evals/history/lib/run.mjs:172-177`. The diff only adds a line, so no behaviour is removed. If the person skips the step, the arm runs as every arm did on `main`: slower, with the right code.
- **Do not touch:** do not give a session write access to the store, and do not leave fields of `package.json` out of the key. See the lines on the shell's writes and on graders under Reviewed and Dismissed.
- **Proof:** `node docs/reviews/t3/compute-eval-store/repro/edited-script-misses-store.cjs` prints `{ warm: 1, same: 0, edited: 1 }` and exits 1. It shows the cause, which the recommended fix documents and does not remove, so it still exits 1 afterwards. The fix is verified when `grep -n 'names a new, empty store' evals/history/README.md` finds the line, and the command in that line runs from the repo root.

## Reviewed and Dismissed

- held: a router suite in a real session takes its packages from the store. 2,362 entries and 8 compiler lists were read, no read failed, and the only refusal was the update of the folder's time, which the transformer allows for.
- held: the shell writes to the store. Creating a file or a folder, touch, append, `chmod`, `chflags` and a rename were all refused with "Operation not permitted". The `chmod` command reported success once for a mode the file already had, and the system call itself was refused in the next session.
- held: a link gets around the write fence. `ln` of an entry into the session's tree was refused, and so was a write through a symlink to the store.
- held: the file tools reach the store or the home folder. `Read` was refused as outside the working directory, also through `..`, and `Write` by the permission settings.
- held: the rest of the home folder opens. The home folder, `~/Library/Caches`, `~/Library/Caches/phon`, `~/Documents`, `~/.t3`, `~/.zshrc` and `~/.claude/settings.json` were refused, and so was `..` from inside the store.
- cleared: `~/.gitconfig` is readable in Bash. A session of `main` reads it too, so this branch did not open it, and `evals/history/lib/run.mjs:172-177` does not name it.
- held: the store holds private text. No file in it holds the home folder's path, a temporary folder's, a worktree's, or a term of the private list.
- held: a store that can only be read breaks the transformer. With mode 0555, a hit came from the store, and a miss, a lost compiler list and a new toolchain were each compiled to the right code with no error.
- held: the two paths differ with another `HOME`. They were equal with a trailing slash, with another folder, and with `..` in the value.
- cleared: the two paths differ on Linux. `evals/history.test.mjs:379`, and the README at line 27, limit this to the Mac, and `Library/pnpm` in the same list is the Mac's as well. A session on Linux would compile for itself, as it did before.
- held: the new test cannot fail. With a wrong folder in `allowRead`, it went red on `toContain(STORE)`.
- cleared: another checkout drops the store during a session. `apps/app/test/router/shared-transforms.js:193-200`, a file that is gone reads as `null` and is compiled, and only a folder unused for 30 days is dropped.
- cleared: a session's edits reach the store through a grader, which runs outside the sandbox. An entry is keyed by the file's source and the contents of the compiler (`apps/app/test/router/shared-transforms.js:90-106`, `:304-309`), so an edited file makes another entry. The README already says that graders run a session's tests outside the sandbox, and `main` does the same.
- cleared: a caller relies on the old exports. `apps/app/test/router/shared-transforms.js:368-373` adds `STORE` and changes no other name, and Jest loads the file by its path (`apps/app/jest.config.js:20`).

## Verdict

One proven break, LOW. No merge blocker. Finding 1 is a follow-up: one line in the README.
