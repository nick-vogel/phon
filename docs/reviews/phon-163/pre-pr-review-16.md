# Pre-PR review: phon#163 Cut the last repeated app tests, and fix the script tests (adversarial)

**Branch:** `phon-163-app-tests-2` vs `origin/main` (merge-base `6004683`, Merge pull request #177 from nick-vogel/phon-163-server-source)
**Reviewed at:** HEAD `461f57a` (Merge remote-tracking branch 'origin/main' into phon-163-app-tests-2) + 0 files with uncommitted changes, 0 untracked, 23 files total, +587 / −604 (+211 / −564 outside `docs/reviews/`)
**Reviewed against:** phon#163, the body of PR #175, the audit's ledger, and `.claude/rules/`
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), adversarial pass

The folder holds 12 review docs and no number 12, so this doc takes 14, the number after the highest.

## What was verified and how

Every break of the source ran in scratch copies outside the repository. "Old tests" are the test files at `6004683`, "new tests" those at HEAD. The runs here used Node 26.3.0.

| Check                                                 | Method                                                                                                           | Result                                                                                                    |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Setup: app Node tests                                 | `node --test 'test/*.test.ts'` at HEAD                                                                           | 329 pass                                                                                                  |
| Setup: router tests                                   | Jest at HEAD, in two parts                                                                                       | 176 pass (119 in the 8 changed files, 57 in the other 12)                                                 |
| Setup: script tests                                   | `vitest run` at HEAD                                                                                             | 159 pass                                                                                                  |
| Setup: lint and app types                             | `biome check .`, `tsc --noEmit` for the app and for `test/router`                                                | Pass                                                                                                      |
| Attack 1: removed unit tests                          | 83 edits to `channel-messages.ts`, `pending-sends.ts` and `theme.ts`, each run against the old and the new tests | Held: 64 caught by both, 6 only by the new, 12 by neither, 1 only by the old (see Reviewed and Dismissed) |
| Attack 2: composer height constants                   | Six more edits to the line count in `theme.ts`                                                                   | Held: the old and new tests agree on all six                                                              |
| Attack 3: sign-in name press                          | The name rows stay pressable while a choice is in flight                                                         | Held: old and new tests fail                                                                              |
| Attack 4: discard                                     | Discard leaves the row on screen                                                                                 | Held: old and new tests fail                                                                              |
| Attack 5: client IDs                                  | Every send gets one fixed client ID                                                                              | Held: old and new tests fail                                                                              |
| Attack 6: birthdate conflict                          | The conflict branch never runs                                                                                   | Held: old and new tests fail                                                                              |
| Attack 7: pull under a channel                        | The pull's wait is not cleared when a channel opens                                                              | Held: old and new tests fail                                                                              |
| Attack 8: wrapper wiring                              | A wrapped build, a profile with an argument, a missing profile script                                            | Held: the new test fails on all three, the old one passed the wrapped build                               |
| Attack 9: identity by export or config file           | `GIT_AUTHOR_*` and `GIT_COMMITTER_*`, then a global and a system config with an identity and signing on          | Held                                                                                                      |
| Attack 10: identity by `git -c` or `GIT_CONFIG_COUNT` | `repro/injected-identity.sh`, and the same test at `6004683` under `git -c`                                      | **Broke**, finding 1                                                                                      |
| Attack 11: folders left behind                        | The privacy suite with an empty `TMPDIR`                                                                         | Held: none left at HEAD, one left at `6004683`                                                            |
| Fix for finding 1                                     | The three suites that use `gitIn`, with the recommended diff                                                     | 87 of 87 pass, plain and under `git -c user.email=`                                                       |
| Not run here                                          | Server tests, a phone or Simulator run                                                                           | The branch changes no server file.                                                                        |

**Overall:** The cuts hold. No realistic edit to the source that the old tests caught gets past the new ones, and six edits are caught only now. One LOW break is proved: a git identity passed by `git -c` or `GIT_CONFIG_COUNT` still reaches the scratch repositories, as it does on `main`.

## Confirmed Issues

### 1. A git identity passed by `git -c` or `GIT_CONFIG_COUNT` still makes the privacy test fail — LOW

- **Location:** `scripts/lib/scratch-repo.mjs:12` and `:15-22`
- **Attribution:** Pre-existing, untouched. The same test fails the same way at `6004683` under `git -c user.email=`, whose `gitIn` passed `envWithoutGitDiscovery()` alone. What this branch adds is the promise it breaks: "under the repository's own identity" at line 14, from `52aa988` (phon#163 fix the three open findings in the script tests), and the sentence in PR #175 that the scratch repositories ignore an identity from the environment and from the caller's git config.
- **Real-world trigger:** Someone runs the script tests from a git alias or a personal git hook, under a command such as `git -c user.email=<address> push`, or from a shell or tool that exports `GIT_CONFIG_COUNT` with a `user.email`. The repository ships no hook and no documented command does this. LOW: the only effect is one false test failure, which is loud. Nothing private passes the real check because of it.

**Evidence**

```js
const IDENTITY = ['AUTHOR', 'COMMITTER'].flatMap((who) => [`GIT_${who}_NAME`, `GIT_${who}_EMAIL`])
...
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
  }
  for (const name of IDENTITY) delete env[name]
```

**Failure mode:** Git exports `-c` settings to its children as `GIT_CONFIG_PARAMETERS`, and reads `GIT_CONFIG_COUNT` with its numbered keys and values. Both win over the repository's own config. "fails a range with a commit whose author or committer address holds a term" sets the bad address with `git config`, the caller's address replaces it, and the check passes a clean commit: `expected +0 to be 1` at `scripts/check-private-terms.test.mjs:349`. The other 86 tests of the three suites that use `gitIn` pass.

**Recommended fix**

```diff
-const IDENTITY = ['AUTHOR', 'COMMITTER'].flatMap((who) => [`GIT_${who}_NAME`, `GIT_${who}_EMAIL`])
+const IDENTITY = [
+  ...['AUTHOR', 'COMMITTER'].flatMap((who) => [`GIT_${who}_NAME`, `GIT_${who}_EMAIL`]),
+  'GIT_CONFIG_COUNT',
+  'GIT_CONFIG_PARAMETERS',
+]
```

**Remediation brief**

- **Design intent:** `gitIn` runs git in a scratch repository whose identity comes only from what the test sets with `git config` or `--author`. Nothing in the caller's shell or git setup may decide who a scratch commit is by.
- **Full surface:** `scripts/lib/scratch-repo.mjs:12` alone. Its callers, `check-private-terms.test.mjs`, `check-release-tag.test.mjs` and `check-rollback-target.test.mjs`, need no change.
- **Must preserve:** The four `GIT_AUTHOR_*` and `GIT_COMMITTER_*` names stay in the list. `GIT_CONFIG_GLOBAL` and `GIT_CONFIG_NOSYSTEM` stay as set. The numbered `GIT_CONFIG_KEY_<n>` and `GIT_CONFIG_VALUE_<n>` may stay in the environment, since git reads none of them without the count. Dropping every other setting the caller passes by these two routes is intended.
- **Do not touch:** `runIn` (`scripts/lib/scratch-repo.mjs:29`). `check-private-terms.test.mjs:266` and `:330` pass `GIT_CONFIG_COUNT` through it on purpose, to run the real check under a caller's git settings. Do not move these names into `envWithoutGitDiscovery` for the same reason.
- **Proof:** `sh docs/reviews/phon-163/repro/injected-identity.sh` prints BROKE twice and exits 1 now, and must exit 0 after. Then `pnpm exec vitest run scripts/check-private-terms.test.mjs scripts/check-release-tag.test.mjs scripts/check-rollback-target.test.mjs` passes 87 of 87.

## Reviewed and Dismissed

- held: attack 1, the removed unit tests. The one edit only the old tests caught gives the composer one line at text scales strictly between 2 and 3 and leaves every other scale alone. That is a special case written to slip between the table's rows, not a likely mistake. The ledger row (batch08-12) accepted this cut with the [3.5, 2] row the branch adds. The 12 edits neither version caught are gaps in these unit tests that the branch did not make.
- held: attack 2, the composer's constants. Lines at default scale 7 or 5, a floor of 3 lines, `Math.min`, and dividing by the scale twice are caught by both. `Math.ceil` is caught by neither.
- held: attack 3, a name takes one press. The new test also reads which church and person were sent.
- held: attack 4, a discarded message leaves the screen. The merged test carries the assertion.
- held: attack 5, each send has its own client ID. The assertion moved into "another send stored leaves the latest send's not-sent notice in place".
- held: attack 6, the birthdate conflict, through the shared `openWithARefusedDate()`.
- held: attack 7, a pull that fails under an open channel is not spoken, through the shared `startPull()`.
- held: attack 8, the wrapper test.
- held: attack 9, an identity by export, by global config or by system config, with commit signing on.
- held: attack 11, the scratch repository that stayed behind.
- cleared: the fake server's `JSON.parse` of a request body cannot meet text that is not JSON. `apps/app/src/api/client.ts:101`, `:499` and `:522`, `sync-account.ts:27` and `email-sign-in.ts:143` all send `JSON.stringify`, and photo uploads use `expo/fetch`, which this fake does not replace.
- cleared: `peopleRetryMs` without its `export` breaks no caller. `git grep` finds it only in `apps/app/src/channel-messages.ts`, and the types pass.
- cleared: the README's "each text message" is right. `apps/app/src/api/client.ts:311-323` posts a photo or a GIF with no client ID and `apps/server/src/channel.ts:968` stores it with `clientId: null`, so only a text message can show twice.
- cleared: the PR's own counts. `git diff --numstat` outside `docs/reviews/` gives +211 and −564, and the test names that left the tree all have a row or a sentence in the PR body.
- cleared: the edges around the church and name rows have no test now. The PR body says so, and names the Simulator walk.
- cleared: concurrency has no target of its own in this branch. The one source change drops an `export`, and attacks 3 and 7 cover the double press and the overlapping load.

## Verdict

**1 proven break: 0 CRITICAL, 0 HIGH, 0 MEDIUM, 1 LOW.** Nothing here blocks the merge. Finding 1 is a follow-up.
