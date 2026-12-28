# Pre-PR review: phon#163 Cut the server source nothing needs

**Branch:** `phon-163-server-source` vs `origin/main` (merge-base `5bef83c`, Merge pull request #176 from nick-vogel/phon-quiet-hours-text)
**Reviewed at:** HEAD `0d33f13` (Merge remote-tracking branch 'origin/main' into phon-163-server-source) + 0 files with uncommitted changes, 0 untracked files, 42 files total, +485 / −604
**Reviewed against:** phon#163 (its acceptance criteria and "What must stay true"), pull request #177's own claims, the audit's ledger rows for the server, `.claude/rules/testing.md`, `.claude/rules/public-repository.md`, and the approach decisions of reviews 3, 5 and 6. A fresh review of the whole branch: reviews 1 to 8 covered other parts of the ticket
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), 2 code-review agents + verify pass

## What was verified and how

| Check                                         | Method                                                                                                                                                                                       | Result                                                                                                                                       |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint, types                                   | `pnpm lint`, `pnpm typecheck`                                                                                                                                                                | Both pass                                                                                                                                    |
| Server tests                                  | Vitest and `node --test`, in this worktree                                                                                                                                                   | 1,012 and 28 pass                                                                                                                            |
| App tests                                     | `node --test` and Jest in two shards                                                                                                                                                         | 342 and 178 pass                                                                                                                             |
| Scripts tests                                 | `pnpm test:scripts`                                                                                                                                                                          | 159 pass                                                                                                                                     |
| Private terms                                 | `node scripts/check-private-terms.mjs --range origin/main..HEAD`                                                                                                                             | Exit 0                                                                                                                                       |
| CI                                            | `gh pr checks 177`, PR head `0d33f13`                                                                                                                                                        | Every required job passes                                                                                                                    |
| New tests on the base                         | The four changed test files with new assertions, copied into a scratch checkout of `5bef83c`                                                                                                 | The three new tests and the new-admin push test all pass there, as they should for code that must not change                                 |
| New tests against deliberate breaks           | Scratch checkout of HEAD: another separator in the KLIPY hash, no reactions in `asItStands`, no reactions on the deleted copy, a sweep that rethrows, a new-admin push at `time-sensitive`   | Each break turns its own test red                                                                                                            |
| KLIPY hash                                    | `printf 'klipy-customer:ben' \| shasum -a 256`                                                                                                                                               | Matches the value in `gifs.test.ts`                                                                                                          |
| Sign-in and connect routes, base against HEAD | An agent ran both versions of the modules under Node over 1,386 requests (9 paths, 4 methods, 7 query strings, 8 bodies)                                                                     | Same status, headers and body in each. The harness was not kept                                                                              |
| JSON body reader, base against HEAD           | The same agent, in workerd, over 12 bodies: empty, array, null, scalar, bad JSON, BOM, invalid UTF-8 and others                                                                              | Same answer in each. The harness was not kept                                                                                                |
| Dropped wire fields                           | `git grep` for `adminId`, `reporterId`, `requestedAt`, and `git log --all -S` over `apps/app/src` and `apps/app/app`. The local history starts on 2026-11-12, before the first public commit | No reader now, and no commit that ever named one                                                                                             |
| Query plans                                   | `EXPLAIN QUERY PLAN` in the `sqlite3` command line tool on tables of the same shape                                                                                                          | One message's reactions use the `UNIQUE (message_id, …)` index. `history` with `ids` uses the index on `id`, and an empty list gives no rows |
| Fit with open work                            | `git merge-tree --write-tree HEAD` with pull requests #178 and #175, then a grep of each merged tree's tests for dropped names                                                               | No conflict and no use of a dropped name. The merged trees' suites were not run                                                              |
| Recommended fixes 1 and 2                     | Applied in a scratch checkout: types, `biome check apps/server`, all server tests                                                                                                            | All pass                                                                                                                                     |
| A real phone, or the deployed Worker          | Not run                                                                                                                                                                                      | This review started no device and called no deployed server                                                                                  |

**Overall:** The branch does what it says. No finding changes what a person or the app receives, and there is no confirmed finding above LOW. The four LOW findings are leftovers of the same kind of cut, one test that can leave the console silent, and two comments. The branch can go to the merge owner as it is.

## Approach decisions

- The plain answers and the JSON object reader live in `apps/server/src/http.ts`, which imports nothing. A 204 that carries `NO_STORE` stays written out where it is, since `noContent()` has no header.
- A stored message is dressed by `asItStands` in `apps/server/src/channel.ts`, the deleted copy included (finding 1).
- A test that silences the console restores it in a `finally`, as `loggedSync` in `apps/server/test/roster-sync.test.ts` does (finding 3).
- Dropping `adminId`, `reporterId` and `requestedAt` follows the audit's row batch02-23, which kept `Message.churchId` as proof of tenant isolation.

## Confirmed Issues

### 1. Three copies remain of what the branch writes once — LOW

- **Location:** `apps/server/src/channel.ts:656`, `apps/server/src/channel.ts:226` and `:230`, `apps/server/src/planning-center.ts:543`
- **Attribution:** pre-existing, untouched. Each is in `git show 5bef83c:<path>`. The branch added the shared helper and left these beside it
- **Real-world trigger:** none known. Nothing is wrong today. The cost comes with the next change to one of these rules, which would miss a copy. LOW

**Evidence**

```ts
const marked = toMessage(
  { ...row, deleted_at: deletedAt, deleted_by: personId },
  this.reactionsByMessage(row.church_id, row.channel_id, row.id).get(row.id) ?? [],
)
```

```ts
const claims: unknown = JSON.parse(new TextDecoder().decode(bytes))
return typeof claims === 'object' && claims !== null && !Array.isArray(claims)
  ? (claims as Record<string, unknown>)
  : null
```

**Failure mode:** The pull request says the plain answers, the JSON object reader and the way reactions and a pin go on a message are written once. The delete path dresses its own message, the token payload has its own object check, and the socket route writes its 404 twice.

**Recommended fix**

```diff
--- apps/server/src/channel.ts
+import { notFound } from './http.ts'
@@ both 404 answers of the socket route
-      return new Response('Not found', { status: 404 })
+      return notFound()
@@ the delete path
-    const marked = toMessage(
-      { ...row, deleted_at: deletedAt, deleted_by: personId },
-      this.reactionsByMessage(row.church_id, row.channel_id, row.id).get(row.id) ?? [],
-    )
+    const marked = this.asItStands({ ...row, deleted_at: deletedAt, deleted_by: personId })
--- apps/server/src/planning-center.ts
+import { parseJsonObject } from './http.ts'
@@ decodeJwtPayload
-    const claims: unknown = JSON.parse(new TextDecoder().decode(bytes))
-    return typeof claims === 'object' && claims !== null && !Array.isArray(claims)
-      ? (claims as Record<string, unknown>)
-      : null
+    return parseJsonObject(new TextDecoder().decode(bytes))
```

**Remediation brief**

- **Design intent:** A deleted message is sent marked to those who may see deleted messages, with its reactions and no pin, because deleting drops the pin's row. `http.ts` imports nothing, so any module can use it.
- **Full surface:** `apps/server/src/channel.ts:226`, `:230` and `:656-659`, and `apps/server/src/planning-center.ts:543-546`. A grep of `apps/server/src` finds no other plain 404 or JSON object parse of this shape.
- **Must preserve:** The delete path calls `asItStands` after the transaction that runs `DELETE FROM pins`, so no pin is found. That adds one read of the channel's pins for each delete. The outer `try` in `decodeJwtPayload` stays, because `atob` throws. Suites: `reactions.test.ts`, `moderation.test.ts`, `deleted-messages.test.ts`, `sign-in.test.ts` and `connect.test.ts` in `apps/server/test`.
- **Do not touch:** The two answers with `status: 204, headers: NO_STORE` (`apps/server/src/connect.ts:88`, `apps/server/src/email-sign-in.ts:273`). See Reviewed and Dismissed.
- **Proof:** `grep -nE "new Response\('Not found'|const marked = toMessage\(" apps/server/src/channel.ts; grep -n "const claims: unknown" apps/server/src/planning-center.ts` prints four lines now and none after. Then `pnpm --filter @phon/server test`.

### 2. Fifteen exports are still used only in their own file — LOW

- **Location:** `apps/server/src/roster-sync.ts:32`, `:50`, `:318`, `:496`, `:506`, `:529`, `:540`; `apps/server/src/planning-center.ts:10`, `:16`, `:19`, `:138`; `apps/server/src/expo-push.ts:48`, `:53`, `:59`; `apps/server/src/alerts.ts:59`
- **Attribution:** pre-existing, untouched. The branch took the word from the ten names the audit listed (batch02-36), and these are not on that list
- **Real-world trigger:** none. Nothing changes at run time. LOW

**Evidence:** `git grep -lw <name> -- apps scripts packages .github` finds one file for each of `teamChannelId`, `ServicesRoster`, `readRoster`, `PeopleProfile`, `readProfiles`, `ProfileRead`, `readProfile`, `PLANNING_CENTER_ORIGIN`, `USER_AGENT`, `planningCenterFetch`, `BirthdateRequestPushData`, `NewAdminPushData`, `ReportPushData` and `AlertCase`. `Client` is also a word in the generated `apps/server/worker-configuration.d.ts`, which does not import it.

**Failure mode:** Commit `b012db7` says "exports only their own file uses lose the word", which reads as all of them. `MessagePushData` lost it and its three siblings in the same file did not.

**Recommended fix:** Remove the word `export` from the fifteen declarations and change nothing else.

**Remediation brief**

- **Design intent:** An export says that another module depends on the name. Types that describe what an exported function takes or gives back may stay exported.
- **Full surface:** the fifteen places above.
- **Must preserve:** `Directory`, `closeLostSockets`, `syncChurch` and `syncAllChurches` in `roster-sync.ts` have outside readers. `PushTarget`, `BadgedDevice`, `PushContext` and `ExpoPushMessage` in `expo-push.ts` do too.
- **Do not touch:** `ReadOptions`, `AuthorizeRequest`, `CodeExchange` and the other types of exported functions, which this review did not count.
- **Proof:** `grep -nE "^export .*\b(teamChannelId|ServicesRoster|readRoster|PeopleProfile|readProfiles|ProfileRead|readProfile|PLANNING_CENTER_ORIGIN|USER_AGENT|planningCenterFetch|Client|BirthdateRequestPushData|NewAdminPushData|ReportPushData|AlertCase)\b" apps/server/src/{roster-sync,planning-center,expo-push,alerts}.ts` names all fifteen declarations now. After the fix it may still name an exported function that takes one of them on the same line, and no declaration. Then `pnpm typecheck`.

### 3. The new sweep test leaves the console silent when it fails — LOW

- **Location:** `apps/server/test/roster-sync.test.ts:335`
- **Attribution:** introduced, by `4d18fd2` (phon#163 share the roster sync's sweeps and its reading of a name)
- **Real-world trigger:** a developer breaks the catch in `sweep`. The test goes red as it should, and the later tests in that file then run with `console.error` silenced, so their logs are missing. LOW: it touches only a run that already fails

**Evidence**

```ts
const logged = vi.spyOn(console, 'error').mockImplementation(() => {})

await syncChurch(envWithDirectory(churchId, directory), churchId)

const lines = logged.mock.calls.map(([line]) => String(line))
logged.mockRestore()
```

**Failure mode:** `syncChurch` rejects, so `mockRestore` never runs. The rejection was seen in the scratch checkout with a sweep that rethrows ("sessions is down"). No `restoreMocks` or `restoreAllMocks` is set in `apps/server/vitest.config.ts` or `apps/server/test/support`. The lost logs were read from the code, not run.

**Recommended fix**

```diff
     const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
+    let lines: string[]
 
-    await syncChurch(envWithDirectory(churchId, directory), churchId)
-
-    const lines = logged.mock.calls.map(([line]) => String(line))
-    logged.mockRestore()
+    try {
+      await syncChurch(envWithDirectory(churchId, directory), churchId)
+      lines = logged.mock.calls.map(([line]) => String(line))
+    } finally {
+      logged.mockRestore()
+    }
```

**Remediation brief**

- **Design intent:** The test holds that one failed sweep stops neither the other sweeps nor the closing of lost sockets, and that each failure is logged. `loggedSync` in the same file already restores the console in a `finally`.
- **Full surface:** `apps/server/test/roster-sync.test.ts:335` only. The file's other spy is in `loggedSync`, which is right.
- **Must preserve:** The calls are read before `mockRestore`, which clears them. Every assertion of the test stays.
- **Do not touch:** the order of the sweeps and the socket closes in `apps/server/src/roster-sync.ts`.
- **Proof:** `pnpm --filter @phon/server exec vitest run test/roster-sync.test.ts` passes. With `throw error` in the catch of `sweep`, the test still fails with "sessions is down". Undo that change after.

### 4. Comment hygiene — LOW (aggregated)

- `apps/server/src/http.ts:2-3` — "It imports nothing, so a module that loads under Node, as `sign-in.ts` does, can use it." → "It imports nothing, so a module the Node tests load, such as `caller-limits.ts`, can use it." This branch moved the import that made the Node tests load `sign-in.ts`, and no Node test reaches it now.
- `apps/server/src/church-directory.ts:1522` — "working for 10 minutes" → "working for `CODE_MINUTES`". The number now lives in one place, and this is a second one.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- An open channel could now be made by someone who does not serve — `creatableKinds` gives a member nothing, and `countsAsServing` is true for each admin and chat admin. A minor still gets none.
- A stored mentions column that is not a JSON array now throws — the column is `NOT NULL DEFAULT '[]'` and its one writer stores `JSON.stringify` of a checked list of strings.
- The removed `default` and last `methodNotAllowed` in `worker.ts` were reachable — `MESSAGE_ROUTE` and `CHANNEL_ROUTE` allow only the words the code handles. A word added later without its own branch would reach the socket's 426, after sign-in and the read gate. The audit asked for this shape.
- A dropped wire field breaks a phone that has an older build — no commit of the app's source named one.
- The reporter shows to the person who wrote the message — the name is still "a member" on both lists, and the test still checks the whole answer for the ID and the name.
- The start routes ask for the wrong access — `openid`, `openid people` and `openid people services groups`, each with its own callback, as before.
- Sessions already stored stop working — the hash is the same SHA-256 in lower case hex.
- A Group member gets another name — the Groups read does not ask for `full_name`, so the added branch does not run.
- `waits: false` changes a read a person waits on — each caller passed `retries: 0` and `pace: false` together.
- `closeLost` now swallows a failed close when a socket is refused — the answer is then the 404 it was meant to be.
- The new tests pass on the base, so they prove nothing — they hold behaviour a refactor must keep, and each one failed on a deliberate break. Keep them.
- The two 204 answers with `NO_STORE` in `connect.ts` and `email-sign-in.ts` should use `noContent()` — that would drop the header.

## Minor / nits

- `asItStands` reads one message's reactions but the whole channel's pins, and `history` with `ids` still reads the whole channel's reactions and pins. The base read as much or more. `pins.message_id` is a primary key, so narrowing it later is cheap.
- With `adminId` gone, the oversight log's answer cannot tell two admins of one name apart. The app never could, since it shows only the name. The audit's row says so, and the pull request does not.
- `isObject` in `gifs.ts` and the object checks in `alerts.ts`, `expo-push.ts` and `planning-center.ts` are the same test on values that are already parsed. Sharing them is outside the audit's rows.

## Test quality

Tests added: 3, and one strengthened (the new-admin push in `connect.test.ts`). Green against `5bef83c`: all 4, which is right for tests written before a refactor. Each went red on a deliberate break. Tautology shapes found: 0. Removal tests: 0. The checks that moved from `adminId` to `adminName` lose nothing, since each seeded church has one admin of each name.

## Before opening the PR

- **CI readiness:** Pull request #177 is already open at this HEAD, and its checks pass.
- **Commit hygiene:** The tree is clean but for this file. Each commit carries one kind of cut.
- **Likely reviewer asks:** The pull request already names the one change to what the server answers. It could add the line on two admins of one name.

## Verdict

**Ready.** No CRITICAL, HIGH or MEDIUM finding, so nothing blocks the merge. The four LOW findings can be fixed here or follow later.
