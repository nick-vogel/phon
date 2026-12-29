# Pre-PR review: phon#156 sign-out finishes, re-check of review 1's fixes

**Branch:** `phon-156-sign-out` vs `origin/main` (merge-base `e243281`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `cdb5aa2` (phon#156 Review 1: name the fixes), with no uncommitted changes and no untracked files. The branch is 10 files, +883 / −43
**Delta under review:** only the fixes for `docs/reviews/phon-156/pre-pr-review-1.md`:

- `5633557` (phon#156 pre-PR review 1 finding 1: A finished sign-out stops the last person's alerts, whoever is signed in now), which also claims finding 3
- `9e12bff` (phon#156 pre-PR review 1 finding 2: Finishing a sign-out deletes only the session it is for)

**Reviewed against:** review 1's findings 1, 2 and 3 and their briefs
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), re-check by one reader, no agents

## Prior-review closure

| Finding                                                       | Verdict         | Evidence                                                                                                                               |
| ------------------------------------------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 1. The last person's alerts stay when another church signs in | Closed          | The retry names the push token when the signed-in session is for another church. Its test fails on the fix's parent and passes at HEAD |
| 2. A retry can delete the newer person's stored session       | Closed          | The stored session is deleted only when it is the one being finished. Its test fails on the fix's parent and passes at HEAD            |
| 3. A sign-in during the push token read can stop alerts       | Closed          | The signed-in session is now read after the push token. Its test fails on the parent of `5633557` and passes at HEAD                   |
| 4, 5, 6 (LOW)                                                 | Open, as listed | The closure table marks them open and no commit claims them, so they were not re-checked                                               |

The closure table and the commit list agree.

## What was verified and how

Every experiment ran in throwaway copies outside the repository, on Node 24.

| Check                             | Method                                                                                                            | Result                                                                                                                                    |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Review 1's preserved repros       | Looked for `docs/reviews/phon-156/repro/`                                                                         | Not run: the folder was never committed, so review 1's "Proof" commands do not run. The regression tests the fixes added took their place |
| The three regression tests        | HEAD's `unfinished-sign-out.test.tsx` on each fix's parent and at HEAD                                            | On the parent of `5633557` all three fail. On the parent of `9e12bff` only finding 2's fails. At HEAD all 14 tests in the file pass       |
| The tests pin the fix             | At HEAD, the same-church condition dropped, and the session read moved back before the push token read            | Each edit fails the test for its finding                                                                                                  |
| Regression probes                 | Eight throwaway tests on both parents and at HEAD (list below)                                                    | None passes on a parent and fails at HEAD                                                                                                 |
| The church in a session token     | Read `newSession` and `sessionToken` in `apps/server/src/session.ts`                                              | `churchOf` splits at the last dot, as the server does                                                                                     |
| A token sent for the other church | Read `endSession` in `apps/server/src/church-directory.ts`                                                        | It deletes only a row of that church, that token and that session's person, so the signed-in person's row at their own church stays       |
| App router tests                  | Jest at HEAD                                                                                                      | 198 pass                                                                                                                                  |
| App Node tests                    | `node --test 'test/*.test.ts'` at HEAD                                                                            | 332 pass                                                                                                                                  |
| Types, lint, privacy              | `tsc --noEmit` for the app and `test/router`, `biome check .`, the privacy check with `--range origin/main..HEAD` | Pass                                                                                                                                      |
| Server suite                      | Not run                                                                                                           | Neither fix changes a server file                                                                                                         |
| A phone or simulator              | Not run                                                                                                           | The checks drove the real modules on the test fakes only                                                                                  |

The probes: a finished session still stored while a newer one is signed in, with the newer one's write failing (one probe) and with the old one put back in the store (another); two entries with a delete that fails; two entries with the second one stored; a server that cannot be reached; a newer session that one start cannot read; someone from another church signed in; a push token read that fails. Two of them failed on the parent of `9e12bff` and pass at HEAD: an old session put back in the store no longer signs in again, and a failing delete no longer holds up the other entries. Review 1 predicted both under "Also closes". The unreadable newer session fails on both sides (finding 1 below).

**Overall:** Findings 1, 2 and 3 are closed, and no regression was found. Two LOW notes outside the re-check follow. Neither blocks the PR.

## Confirmed Issues

### 1. A start that cannot read the newer session can silence that person's phone until the next good start (outside the re-check) — LOW

- **Location:** `apps/app/src/api/client.ts:516-520`
- **Attribution:** introduced by the branch in `29686a8`, not by either fix. The probe fails the same way on both parents and at HEAD.
- **Real-world trigger:** the same person has signed in again at the same church, their earlier sign-out is still on the list, and one start fails to read the stored session. How often a phone fails that read was not measured.

**Evidence**

```ts
const current = bearerToken()
return current !== null && churchOf(current) === churchOf(token) ? null : deviceToken
```

**Failure mode**: with the read failed, `bearerToken()` is null, so the retry names the phone, and the server deletes that person's device row. The phone gets no alerts until a start reads the session, or the person signs in, and registers the phone again. The session itself is kept, which is what finding 2 asked for.

**Recommended fix**: none now. The app shows sign-in during that launch, and the next good start repairs it.

### 2. The signed-in check in `forgetStoredSession` has no test (outside the re-check) — LOW

- **Location:** `apps/app/src/api/session.ts:69`
- **Attribution:** introduced by `9e12bff`. The code is right. It belongs with the untested safeguards in review 1's finding 5.
- **Real-world trigger:** none today. A later edit could drop the line unnoticed.

**Evidence**

```ts
if (state.get().token !== null) return false
```

**Failure mode**: with the line removed, all 14 tests in `unfinished-sign-out.test.tsx` still pass. A sign-in that lands while the store is being read is then deleted: the test below fails without the line (the next launch is signed out) and passes at HEAD.

**Recommended fix**: add the test. `launch` needs one more option, `duringRead?: (key: string) => void`, called in its `getItemAsync` after `working.getItemAsync(key)` answers and before the value is returned.

```ts
test('someone who signs in while a finish reads the store keeps their session', async () => {
  await signOutOffline()
  await SecureStore.setItemAsync(SESSION_STORAGE_KEY, 'church-1.left')
  answerServer('POST', '/me/sign-out', { status: 204 })
  let signIn: (() => void) | undefined
  const app = await launch({
    duringRead: (key) => {
      if (key === SESSION_STORAGE_KEY) signIn?.()
    },
  })
  signIn = () => void app.saveSession('church-1.newer')

  await app.finishSignOuts()

  expect((await launch()).bearerToken()).toBe('church-1.newer')
})
```

**Remediation brief**

- **Design intent:** no `await` sits between the signed-in check and the delete, so a sign-in's write always comes after the delete.
- **Full surface:** `apps/app/test/router/unfinished-sign-out.test.tsx`, the `launch` helper and one new test.
- **Must preserve:** the 14 tests in the file.
- **Do not touch:** `forgetStoredSession`.
- **Proof:** remove the line, run `cd apps/app && npx jest unfinished-sign-out`, see the new test fail, then restore it.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- The retry now reads the push token even when someone is signed in: intended by review 1's brief, and the read keeps its 2 second limit.
- A push token read that fails or times out ends the session with no phone named: kept on purpose by review 1's brief, as in `signOut`.
- A stored session that can never be read keeps an entry on the list: expo-secure-store 58.0.3 on Android removes a value it can no longer decrypt and answers null in the usual case (a changed key), and review 1's brief accepts a failed read ending one pass.

## Test quality

The two fixes add 3 tests and change the session names in the others to the server's form. All 3 fail on the parent of their fix. No tautology shapes and no removal tests found.

## Before opening the PR

- **CI readiness:** types, lint, the app suites and the privacy check pass at HEAD.
- **Commit hygiene:** this review adds only this file.
- **Likely reviewer asks:** as in review 1, a run on a phone of an offline sign-out followed by a restart.

## Verdict

**Ready to open the PR, with follow-ups.** The gate from review 1 (findings 1 and 2) is met, and finding 3 is closed. The follow-ups are review 1's findings 4, 5 and 6 and the two notes above, all LOW.
