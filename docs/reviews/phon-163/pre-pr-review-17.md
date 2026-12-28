# Pre-PR review: phon#163 Share the server tests' setup, and fix the open review notes

**Branch:** `phon-163-server-test-helpers` vs `origin/main` (merge-base `f8b85707dcc72c6ab51cc785c046eeba63cfdb57`, Merge pull request #175 from nick-vogel/phon-163-app-tests-2)
**Reviewed at:** HEAD `531940e6b15fad93378d758567d7fa0de0a6ce51` (Merge remote-tracking branch 'origin/main' into phon-163-server-test-helpers), with no uncommitted changes and no untracked files. 59 files, +1182 / −2267
**Reviewed against:** issue phon#163, pull request #179, `AGENTS.md`, `.claude/rules/`, and the open findings of reviews 10, 13, 15 and 16. A fresh review of the whole branch (`--fresh`)
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), 2 code-review agents + verify pass

## What was verified and how

| Check                                   | Method                                                                                                                                                   | Result                                                                                                                                                                     |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint and types                          | `pnpm lint`, `pnpm typecheck`                                                                                                                            | Pass. The types pass with `apps/server/test/env.d.ts` gone                                                                                                                 |
| Server suite                            | `pnpm test` in `apps/server`                                                                                                                             | 969 Vitest and 29 Node tests pass. The base has 971 Vitest tests                                                                                                           |
| Script suite                            | `pnpm test:scripts`                                                                                                                                      | 159 pass                                                                                                                                                                   |
| App suite                               | Only `sign-in-flows.test.tsx` was run here, in a scratch copy                                                                                            | 17 pass. The rest was not run here. CI's "App tests" passed on pull request #179                                                                                           |
| No test lost a check: by reading        | Two agents followed each removed `expect`, fixture and literal to where it went                                                                          | None lost. Several got stronger, since the shared helpers check a status the old code ignored                                                                              |
| No test lost a check: 8 chosen faults   | Each fault put in the source of a scratch copy of HEAD and of the base, full Vitest suite. Then again on HEAD with the test files named                  | All 8 caught on HEAD. The base misses one, the list grouped by kind                                                                                                        |
| No test lost a check: 38 sampled faults | One-token faults drawn at random from 1,374 places in `apps/server/src` that both sides share. The base's suite ran only for a fault HEAD's suite missed | 31 stopped HEAD's suite. 7 passed on both sides. None was caught by the base alone. The first failing test was not recorded, so a timeout under load could count as caught |
| Two "waits in the queue" push tests     | An agent took both `liveRow` checks out of `alert()` in a scratch copy                                                                                   | Both tests fail, so the shared held Expo still proves the order                                                                                                            |
| `envWith` as a spread                   | An agent compared the keys of `env` before and after                                                                                                     | All 19 bindings are own and enumerable, and all arrive                                                                                                                     |
| Review 13, finding 1                    | `churches.slice(-1)` in `email-sign-in.tsx`, scratch copy                                                                                                | The test now fails, as it should                                                                                                                                           |
| Review 15, finding 1                    | The channel list sorted by kind, then name                                                                                                               | `youth-access.test.ts` fails on HEAD. The base passes                                                                                                                      |
| Review 16, finding 1                    | The deleted `injected-identity.sh`, taken from the base and run on HEAD                                                                                  | "held" twice, exit 0                                                                                                                                                       |
| Exports taken away                      | `git grep -lw` for 14 of the 15 names, and the type check for all                                                                                        | Each of the 14 is in one file only                                                                                                                                         |
| Pull request's numbers                  | `git diff --numstat` on `apps/server/test`, `git grep -l support/fixtures`                                                                               | 1,151 added, 2,175 removed and 21 files, as it says                                                                                                                        |
| Private material                        | `pnpm check:private` on the tree and on `f8b8570..HEAD`, and authors read by hand                                                                        | Pass. Each author is a noreply address                                                                                                                                     |
| Not run                                 | Simulator, device, and a real Planning Center, Expo or KLIPY                                                                                             | The branch changes nothing a person sees                                                                                                                                   |

**Overall:** The branch does what the issue asks. No behaviour changed and no test lost a check. The four open review notes it claims to fix are fixed. Three LOW findings remain, and none has to be fixed before the merge.

## Approach decisions

- Carried forward: a lost check goes back as an assertion in the test that stays, and a repro script goes once a test catches its fault.
- Setup a test depends on goes through the helper that checks its status (`assignRole`, `connectAs`, `signInAs`, `connectedOrganization`). The precedent is `registerAll` in `apps/server/test/support/expo-push.ts`.
- **Corrected:** review 10, finding 3, said from reading that a console spy left behind silences later tests in the file. A probe shows that it does not here. See Reviewed and Dismissed.

## Confirmed Issues

### 1. The test that a reconnect alerts no one does not check that a second admin exists — LOW

- **Location:** `apps/server/test/connect.test.ts:643`
- **Attribution:** pre-existing, untouched. `git show f8b8570:apps/server/test/connect.test.ts` holds the same unchecked request at line 697. Commit `0d73d9c` (phon#163 send a JSON body one way in the server tests) rewrote the line and kept the gap
- **Real-world trigger:** a later change makes the role request fail in this setup. The test then runs with one admin, the one who reconnects, so nobody is left to alert and "alerts nothing" passes for the wrong reason. No such change exists. LOW: no user path

**Evidence**

```ts
const { planningCenter, organizationId, anaToken } = await churchWithAdmin()
await asSession(anaToken, '/people/cy/role', json('PUT', { role: 'admin' }))
```

**Failure mode:** With the role changed to `'no-such-role'`, the server refuses the request and the test still passes. The test at `:603` makes the same request, checks for 204, and fails.

**Recommended fix**, run in a scratch copy: 51 of 51 pass, the types pass, and the test fails when the role is refused.

```diff
 import {
+  assignRole,
   asSession,
@@
-    await asSession(anaToken, '/people/cy/role', json('PUT', { role: 'admin' }))
+    await assignRole(anaToken, 'cy', 'admin')
```

**Remediation brief**

- **Design intent:** An admin who connects again is signed in, keeps their name and role, and nobody is told of a new admin. A second admin, Cy, has to exist for a wrong alert to have someone to reach.
- **Full surface:** `apps/server/test/connect.test.ts:643` and the import at `:8`. The same request at `:603` and in the loop at `:431` already checks for 204. They may take `assignRole` too, and then `json` leaves the import at `:5` if nothing else in the file uses it.
- **Must preserve:** every assertion after the reconnect, and the 204 checks at `:432` and `:604`, which `assignRole` makes itself.
- **Do not touch:** `churchWithAdmin`, which registers all three devices.
- **Proof:** in `apps/server/test/connect.test.ts`, change `role: 'admin'` on line 643 to `role: 'no-such-role'`. `pnpm --filter @phon/server exec vitest run test/connect.test.ts` passes now. After the fix, the same wrong role passed to `assignRole` must fail it. Put the role back, and it must pass.

### 2. Copies remain of what the shared helpers do — LOW

- **Location:** the list under Full surface
- **Attribution:** the copies are pre-existing. The helpers beside them come mostly from this branch, in `85593c7` (phon#163 share the server tests' church helpers), `98670cf` (phon#163 share the server tests' sign-in and connect helpers) and `6ce664d` (phon#163 share the people and channels the server tests seed)
- **Real-world trigger:** none. Nothing is wrong today. A later change to one of these setups would miss a copy. LOW

**Evidence**, `apps/server/test/roster-sync.test.ts:258`, which is `socketStatus`:

```ts
const socketAgain = await asMember(churchId, 'bo', '/channels/team-11/socket', {
  headers: { upgrade: 'websocket' },
})
expect(socketAgain.status).toBe(404)
```

**Failure mode:** Pull request #179 says the setup that server tests wrote out many times is shared now. A search still finds the places below. Most of the hand-written connects also ignore the status the helper checks, so a failed connect shows up later as a different error.

**Recommended fix:** Use the helper at each place below, and change no assertion. This can go in this branch or in a follow-up.

**Remediation brief**

- **Design intent:** One helper for each setup, which fails at the setup when the setup fails.
- **Full surface**, all in `apps/server/test/`:
  - `connectedOrganization`: `connect.test.ts:163`, `:718`, `:753`, `:795`, `:837`, `:943`, `:989`, `:1035`
  - `connectAs`: `connect.test.ts:402`, `:420`, `:551`, `:645`, `:1044`
  - `signInAs`: `connect.test.ts:426`
  - `historyStatus`: `age-rules.test.ts:123`, `birthdate-entry.test.ts:299`, `:362`, `:445`, `channel-creation.test.ts:132`, `:147`, `:240`, `:267`, `:418`, `moderation.test.ts:147`, `oversight.test.ts:80`, `:169`, `:195`, `:262`, `roles.test.ts:323`
  - `socketStatus`: `roster-sync.test.ts:258`
  - `support/fixtures.ts`: `gifs.test.ts:16` (Ben), `failed-eviction.test.ts:31-33` (Ben, Cy, Dee), `connect.test.ts:546-547` (Ben, Cy), `roles.test.ts:315-316` (Eli, Fay)
  - `postOn`: `announcements.test.ts:61-62`
  - `seedChurch` in place of `churchWithDevices`: `reports.test.ts:249`, whose test never looks at a push
- **Must preserve:** At `connect.test.ts:718` and `:753`, `fakePeople` needs the `services` that `connectedOrganization` answers, so it moves after the connect. `birthdate-entry.test.ts` already has that order. The tests keep every status they check today.
- **Do not touch:** `roles.test.ts:324-328`, which also checks that there is no socket. `church-list.test.ts:198`, which needs the organization's ID before the connect. `channel-creation.test.ts:404`, whose own `staff` differs. `connect.test.ts:95-107`, which reads the run.
- **Proof:** a search of `apps/server/test/*.test.ts` for `asMember` on a path that ends in `/messages`, read for its `.status`, names the `historyStatus` places that fit on one line, and none after. Then `pnpm --filter @phon/server test` passes with 969 Vitest tests, and `pnpm typecheck` passes.

### 3. Comment hygiene — LOW (aggregated)

- `apps/server/test/support/fixtures.ts:18` — "A private channel that Ana and Fay are not in." → "A private channel of Ben, Cy and Dee." Eli is in the same file and is not in it either.
- `apps/server/test/push.test.ts:697` — "and waits until it is pushed" → "and waits until the channel has finished sending its pushes". One caller has every request refused, so nothing is pushed.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- A console spy restored outside a `finally` silences later tests (`age-rules.test.ts:165`, `badge.test.ts:225`, `channel-preview.test.ts:41`, `push.test.ts:499`) — a test that left a spy behind was followed by one that found the real console, and a test added after the two failing age rule tests found it too. Both probes stayed within one file.
- The delete path now sends a pin — `asItStands` runs after the transaction that deletes the pin's row, so it finds none. It costs one more read of the channel's pins, and the pull request says so.
- `parseJsonObject` changes how a token is read — it has the same object check, and it answers null for text that is not JSON, as the outer `catch` did.
- The socket's 404 lost a header — `notFound()` builds the same response.
- Handing on the whole refreshed grant changes the fake — the one extra field is `used`, which `issue` sets to false on the new refresh grant and nothing reads on the access grant.
- The merged GIF table lost the trending refusals — a stranger, a bad page and the turned-off answer on the trending route were each broken alone, and each turned a test red.
- The authorize page helper hides the scopes — each caller writes its own scope and callback, and a wrong scope in either connect start fails its test.
- `postOn` and `postMessage` that throw hide an error frame a test wanted — tests about a refusal read the frame themselves.
- Reports tests without devices lost a check — each converted test was read, and none looks at a push.
- The two deleted repro scripts are still named in reviews 15 and 16 — those docs are records, and earlier fixes in this repository dropped their scripts the same way.
- The seven sampled faults that neither side catches — they are not from this branch. Three change a null to undefined, and two loosen a check for an empty or missing value.

## Minor / nits

- The channel order check sits in "opens each channel kind for the minor and the adult as the rule says" (`youth-access.test.ts:94`), whose name does not say it. Review 15 asked for that place and that title.
- The trending refusals run under "searching GIFs", and the 405 for the choice route runs under "a malformed code request".
- `signInAs` no longer says whose sign-in failed, as `small-group-sync.test.ts` did with `expect(status, id)`.
- `postMessage` in `support/church.ts` repeats what `postFrame` and `postOn` do.

## Test quality

New tests: none by count, since two were merged away. One new check on the server, the channel order, passes on the base because it holds a rule the server already kept. It is the proof of review 15, finding 1, and it fails on the fault, so it stays. The new check in the app's sign-in test is the proof of review 13, finding 1, and it fails on its fault. No removal test and no test that computes its own expectation was found.

## Prior-review closure

| Finding                                              | State                                           |
| ---------------------------------------------------- | ----------------------------------------------- |
| Review 10, finding 1 (three copies in the source)    | Fixed                                           |
| Review 10, finding 2 (fifteen exports)               | Fixed                                           |
| Review 10, finding 3 (console spy in the sweep test) | Fixed, though the harm it named does not happen |
| Review 10, finding 4 (two comments)                  | Fixed                                           |
| Review 13, finding 1 (both churches at sign-in)      | Fixed                                           |
| Review 15, finding 1 (order across kinds)            | Fixed                                           |
| Review 16, finding 1 (identity by `git -c`)          | Fixed                                           |

## Before opening the PR

- **CI readiness:** lint, types, server and script suites pass here, and the checks on #179 pass.
- **Commit hygiene:** the tree is clean but for this doc.
- **Likely reviewer asks:** none beyond the findings above.

## Verdict

**Ready.** Pull request #179 is already open, and nothing here blocks its merge. The three LOW findings can be fixed in this branch or left as a follow-up.
