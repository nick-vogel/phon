# Pre-PR review: phon#163 Share the server tests' setup, and fix the open review notes (adversarial)

**Branch:** `phon-163-server-test-helpers` vs `origin/main` (merge-base `f8b85707dcc72c6ab51cc785c046eeba63cfdb57`, Merge pull request #175 from nick-vogel/phon-163-app-tests-2)
**Reviewed at:** HEAD `b301083c0778d5ae41f69b4dea673a5a8df080aa` (phon#163 pre-PR review 17), with no uncommitted changes and no untracked files. 60 files, +1345 / −2267
**Reviewed against:** issue phon#163, the audit ledger it names, the text of pull request #179, `AGENTS.md` and `.claude/rules/`
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), adversarial pass

## What was verified and how

Every run was in a throwaway copy of HEAD or of the merge-base ("the base"), on one Mac with other work running. "Caught" means at least one test failed.

| Check                                                          | Method                                                                                                                                                                | Result                                                                                                                      |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Setup: server suite                                            | Vitest in 3 shards, then the Node tests                                                                                                                               | 969 and 29 pass. The base has 971 Vitest tests, all passing                                                                 |
| Setup: types, lint, scripts                                    | `pnpm typecheck` in `apps/server`, `biome check .`, `vitest run` at the root                                                                                          | Pass. 159 script tests                                                                                                      |
| Setup: app                                                     | Only `test/router/sign-in-flows.test.tsx`, the one app file the branch changes                                                                                        | 17 pass. The rest of the app suite was not run here. CI's "App tests" passed on pull request #179                           |
| Setup: privacy                                                 | `pnpm check:private --range origin/main..HEAD`                                                                                                                        | No finding printed                                                                                                          |
| Attack 1: a caller's git identity reaches a scratch repository | 8 ways to pass one, on both sides                                                                                                                                     | Broke for `GIT_CONFIG` (finding 1). Held for the other 7                                                                    |
| Attack 2: test order and worker count                          | Vitest with files and tests shuffled (seeds 11 and 202), and with `CI=1` (4 workers)                                                                                  | Held                                                                                                                        |
| Attack 3: a token payload the shared parser reads differently  | `exchangeCodeForTokens` from both sides on 16 payloads                                                                                                                | Held. No difference                                                                                                         |
| Attack 4: a check lost in the move, named faults               | 20 faults: 10 in `apps/server/src`, 10 in `test/support`                                                                                                              | Held. 18 caught at once. The other 2 are attack 5                                                                           |
| Attack 5: the 2 helper faults no test noticed                  | 3 faults in the source those helpers watch                                                                                                                            | Held. All 3 caught                                                                                                          |
| Attack 6: a check lost in the move, random faults              | 44 one-token faults in `apps/server/src`, drawn from about 1,060 places. Each catch repeated twice on the failing test file, but one, repeated once on `gifs.test.ts` | Held. 40 caught, 4 missed by both sides. No repeatable catch by the base alone                                              |
| Attack 7: the shared waits time out more often                 | 2 copies of each side at once, 2 rounds, so 4 full runs a side                                                                                                        | Held. 1 of 4 runs failed on each side, in different tests, each on the 5 s test limit. Four runs is a direction, not a rate |
| Attack 8: the pull request's numbers                           | `git diff --numstat`, a count of the files importing `support/fixtures.ts`, a count of the lost exports                                                               | Held. +1,151 / −2,175, 21 files, 15 names                                                                                   |

**Overall:** The move of the server tests' setup into shared helpers holds. No fault was found that the old tests reliably catch and the new ones miss, and one fault, the channel list grouped by kind, is caught only by the new ones. The one proven break is in the script tests' scratch repository. It is LOW, it is on the base too, and it needs an environment variable that git itself advises against. It does not block the merge.

## Confirmed Issues

### 1. An exported `GIT_CONFIG` sends the scratch repository's identity to the caller's file — LOW

- **Location:** `scripts/lib/scratch-repo.mjs:12`
- **Attribution:** pre-existing, untouched. The repro exits 1 on the base as well. The branch added `GIT_CONFIG_COUNT` and `GIT_CONFIG_PARAMETERS` to this list in `3fc7025` (phon#163 keep an identity from git -c out of a scratch repository), and the same list is where this one belongs.
- **Real-world trigger:** a person who exports `GIT_CONFIG` in their shell runs `pnpm test:scripts`. No script, workflow or document in this repository sets it, and `git help config` calls it "mostly for historical compatibility". So the input is a manufactured one, and the severity is LOW. Upgrade if a tool the maintainers use is found to export it.

**Evidence**

```js
const IDENTITY = [
  ...['AUTHOR', 'COMMITTER'].flatMap((who) => [`GIT_${who}_NAME`, `GIT_${who}_EMAIL`]),
  'GIT_CONFIG_COUNT',
  'GIT_CONFIG_PARAMETERS',
]
```

**Failure mode**: `git config <name> <value>` with no `--file` writes to the file `GIT_CONFIG` names. `initScratchRepo` sets the identity that way, so with the variable exported:

1. `user.name = Maintainer` and `user.email = maintainer@users.noreply.github.com` are written to the caller's own file, over an address it already held.
2. The scratch repository has no identity, so its commits carry the one git makes up from the machine's account and host name.
3. Two tests in `scripts/check-private-terms.test.mjs` fail: "fails a range with a commit whose author or committer address holds a term" and "passes a tree and a range that hold no private term".

**Recommended fix**

```diff
 const IDENTITY = [
   ...['AUTHOR', 'COMMITTER'].flatMap((who) => [`GIT_${who}_NAME`, `GIT_${who}_EMAIL`]),
+  'GIT_CONFIG',
   'GIT_CONFIG_COUNT',
   'GIT_CONFIG_PARAMETERS',
 ]
```

**Remediation brief**

- **Design intent:** `gitIn` runs git in a scratch repository under that repository's own identity, whatever the caller's shell holds. It copies the environment, points the global config at `/dev/null`, turns the system config off, and deletes each variable in `IDENTITY` from the copy. The caller's environment and files are never changed.
- **Full surface:** `scripts/lib/scratch-repo.mjs:12-16` only. `gitIn` is the one place that reads `IDENTITY`. `initScratchRepo` in the same file, and the three test files that import it (`scripts/check-private-terms.test.mjs`, `scripts/check-release-tag.test.mjs`, `scripts/check-rollback-target.test.mjs`), need no change.
- **Must preserve:** the fix removes and reorders no line. `GIT_CONFIG_GLOBAL` and `GIT_CONFIG_NOSYSTEM` stay set after the copy. `check-private-terms.test.mjs:346` still sets a different address with `git config` on purpose, and that write must reach the scratch repository's own file.
- **Do not touch:** `runIn` in the same file. It passes the caller's git config through on purpose: two tests in `check-private-terms.test.mjs` (from lines 266 and 330) hand it `GIT_CONFIG_COUNT`. The scripts it runs never call `git config`, the only command `GIT_CONFIG` affects.
- **Proof:** `sh docs/reviews/phon-163/repro/git-config-file.sh` from the repo root. It exits 1 now, with "BROKE" twice, and must exit 0 with "held" twice. With the diff above in a scratch copy it exits 0, and all 159 script tests pass with `GIT_CONFIG` exported.
- **When the fix itself fails:** there is no fallback to add. A scratch commit under a wrong address still fails the two tests named above.

## Reviewed and Dismissed

- held: a caller's identity by 7 other ways. `GIT_CONFIG_COUNT` with `user.email` and with `author.email`, `GIT_CONFIG_PARAMETERS`, a `GIT_CONFIG_GLOBAL` file, `XDG_CONFIG_HOME`, `EMAIL`, and `GIT_AUTHOR_EMAIL` with `GIT_COMMITTER_EMAIL` each left the scratch address in place on HEAD. The first three took it over on the base.
- held: tests that depend on their order, or on objects now shared through `support/fixtures.ts`. Two shuffled runs and one with 4 workers passed, 969 tests each.
- held: `decodeJwtPayload` through `parseJsonObject`. An array, null, a number, a string, an empty or missing part, bad base64, cut-off JSON, a byte order mark, bad UTF-8, `__proto__`, a repeated key, outer spaces and a 2 MB claim gave the same answer on both sides.
- held: 18 of 20 named faults. They cover the order of the channel list, the `no-store` header on a wrong code, the 405 of the choice route, the flag and the method of the trending GIFs, both connect scopes, the mark, pin and reactions of a deleted message, and `hold`, `registerAll`, `staffPushedTo`, `applyRoster` (two faults), `loggedWhile`, `listedOfKind` and `churchWideOf`.
- held: `directoryTables` always answering an empty list, and `socketStatus` always answering 404, fail no test. Each test that uses them expects exactly that value, and did on the base, with the same number of uses. The source faults they are there for are caught: a session lookup that writes tables, a sign-out that writes tables, and a socket that opens to someone denied.
- held: 44 random source faults. HEAD caught 40. Both sides miss the other 4: `church-directory.ts:2567` and `church-directory.ts:3307` (`OR` for `AND` on `church_id`), `email-sign-in.ts:198` (`>=` for `>` on the longest person ID) and `images.ts:24` (`||` for `&&` in the WebP check). Under load, the first two each stopped some runs in tests that then passed: `church-directory.ts:2567` twice on the base, `church-directory.ts:3307` once on each side. Neither repeated on either side: on `church-directory.ts:2567` in 3 runs of `roster-sync` and 1 of the full suite, on `church-directory.ts:3307` in 4 runs of `birthdate-entry` and 1 of the full suite.
- held: shorter waits. No test on the base passed its own time limit to a shared wait, apart from `plainMessagePushes`, which counted down the same 2 s. Every limit is 2 s on both sides. The one timeout on each side is the 5 s test limit, on tests both sides have.
- held: the counts in pull request #179's text, and its "971 to 969".
- cleared: `envWith` as a copy instead of a proxy, `apps/server/test/support/bindings.ts:21`. A copy no longer sees a binding changed later, but nothing changes `env` in place: `support/flags.ts:33` also builds a copy.
- cleared: a deleted message built by `asItStands`, `apps/server/src/channel.ts:657`. It now reads pins too, but the message's own pin is deleted in the transaction just above, so no `pinned` can appear on it.
- cleared: the socket's 404 through `notFound()`, `apps/server/src/http.ts:24`. The body, status and headers are the ones it replaced.
- cleared: a reader of one of the 15 names that lost their `export`. `apps/server/src/roster-sync.ts`, `planning-center.ts`, `alerts.ts` and `expo-push.ts` hold every use in code, and the type check passes.
- cleared: `connectedOrganization` connecting before `fakePeople`, `fakeGroups` or `fakeEmails` is set up, `apps/server/test/support/flows.ts:154`. An early call to one of those would have no stub, and `network.verify()` in `support/setup.ts` fails the test for it.
- cleared: a test the audit said must stay. The branch drops 3 tests by title, 2 in `gifs.test.ts` and 1 in `email-sign-in.test.ts`, and every row and assertion of each is in the test that absorbed it. The choice route's is now a row of a table, so the count falls by 2.
- cleared: a cut in a file other open work changes. Pull request #180 is the only other one open, and it shares no file with this branch.
- cleared: the two deleted scripts under `docs/reviews/phon-163/repro/`. Earlier commits on this ticket delete a repro in the same way once its finding is fixed, and `git show f8b8570:<path>` still gives both.

## Verdict

**No break blocks the merge.** One proven break, LOW, pre-existing and untouched by the branch: a follow-up. No CRITICAL, HIGH or MEDIUM.
