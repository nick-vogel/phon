# Pre-PR review: phon#156 three server faults

**Branch:** `phon-156-server-faults` vs `origin/main` (merge-base `e243281e9a461e549af774c10320bf6f7a391df8`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `5d6fefdc30c69ae0c6ca922c9e04c794cc9f757c` (phon#156 wrap a long comment line) + 0 files with uncommitted changes, 0 untracked, 16 files total, +618 / −96
**Reviewed against:** the brief "three server faults (part of phon#156)", handed over as a file outside the repository, phon#156 (the epic, closed), `.claude/rules/` and the global review rules. The brief decides where the two differ, since the epic names no single fault.
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6, 2 code-review agents + verify pass, `--fresh`

This is number 3 because `phon-156-message-limit` (PR #183) already holds `pre-pr-review-1.md` and `pre-pr-review-2.md` in this folder, and the two branches would collide on `main`.

## What was verified and how

Every change to the source ran in scratch worktrees outside the repository.

| Check                                                                      | Method                                                                                                         | Result                                                                                                                                                                                                                                                             |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Types, lint, private terms                                                 | `pnpm --filter @phon/server typecheck`, `pnpm lint`, `pnpm check:private` and with `--range origin/main..HEAD` | Pass                                                                                                                                                                                                                                                               |
| Server tests                                                               | `vitest run` in two shards, then the Node tests                                                                | 983 pass, 29 pass                                                                                                                                                                                                                                                  |
| Worker build                                                               | `pnpm --filter @phon/server build` (dry run)                                                                   | Pass                                                                                                                                                                                                                                                               |
| Script tests                                                               | `pnpm test:scripts` in a scratch worktree at HEAD, beside the build and another test run                       | 157 pass, 2 fail in `scripts/dev-server.test.mjs` (connection refused). That file passes, 2 of 2, when run in this worktree at the same HEAD and at the merge-base, and the branch does not touch it. Not a regression; the cause of the one failure was not found |
| CI on PR #185                                                              | `gh pr checks 185`                                                                                             | Pass at this HEAD                                                                                                                                                                                                                                                  |
| New tests at the merge-base                                                | The 5 changed test files and `support/bindings.ts` copied onto the base source                                 | 12 red, 3 green (see Test quality)                                                                                                                                                                                                                                 |
| The image rules, broken on purpose                                         | Five changes to the source, one at a time, against `images.test.ts`                                            | Three go red, two pass (see Test quality)                                                                                                                                                                                                                          |
| A delete between two requests to Expo                                      | New test in `repro/`                                                                                           | Fails: finding 1                                                                                                                                                                                                                                                   |
| A delete that meets an admin's repeated send                               | New test in `repro/`                                                                                           | Fails: finding 2                                                                                                                                                                                                                                                   |
| Both recommended fixes                                                     | Applied together in a scratch copy, whole server suite plus the three repro tests, and `tsc`                   | 986 pass, types pass                                                                                                                                                                                                                                               |
| The hash KLIPY gets                                                        | The test's expected value made again with `openssl dgst -sha256 -hmac`                                         | Matches                                                                                                                                                                                                                                                            |
| Email hashes unchanged                                                     | `keyedHash` compared with the base, and every text email sign-in hashes                                        | Same function, same texts. No email text has a space before its first colon                                                                                                                                                                                        |
| KLIPY itself, a real phone, a client that disconnects, the app's own tests | Not run here. The branch changes no app file; CI ran the app tests                                             | Not run                                                                                                                                                                                                                                                            |

**Overall:** The photo cleanup is sound in every order of events traced, and the KLIPY ID does what the brief asks. The deleted-message fix covers each wait inside the channel, but not the waits between requests to Expo, so a deleted message's text can still reach phones in a channel with more than 100 devices. Fix finding 1 before the merge.

## Approach decisions

- **Read the message again after each wait, right before the send, with nothing awaited in between.** `broadcastUpdate`, `handleReaction` and `handleSend` do this, and finding 1 extends it to each request to Expo.
- **The channel alone decides whether a failed post's file may go.** The Worker never deletes on a guess.
- **Who sees a deleted message comes from the directory's `overseers`,** as `markDeleted` asks it (`apps/server/src/channel.ts:687-690`). Finding 2 uses the same call.

## Confirmed Issues

### 1. A message deleted while its pushes go out is still pushed by every later request to Expo — MEDIUM

- **Location:** `apps/server/src/expo-push.ts:218-222` and `:236-256`
- **Attribution:** pre-existing, untouched. The loop is the same at the merge-base (`git show e243281:apps/server/src/expo-push.ts`, line 233). It is in scope because the brief says no push goes out with the content of a message deleted during a wait, and the branch adds the check that stops one step short.
- **Real-world trigger:** someone posts by mistake in a channel whose recipients have more than 100 devices and deletes it while Expo answers the first request. The same happens in a church where Expo refuses a batch for mixed projects, with any number of devices.
- **Already disclosed in part:** PR #185's text lists the over-100 case as a limit. The brief's chosen limits do not, and neither names the mixed-project case. Accepting it is Nick's call, and then the brief and the comments at `apps/server/src/channel.ts:1113-1118` and `apps/server/src/expo-push.ts:196-202` have to say so.

**Evidence**

```ts
  if (!stillDue()) return
  await sendToExpo(
    churchId,
    messages.filter((message) => owned.has(message.to)),
  )
```

**Failure mode:** With 101 devices and a delete during the first request, Expo receives 101 pushes, where 100 had left before the delete. With two devices of two Expo projects, the first request is refused and delivers nothing, the delete lands, and both devices are then pushed the deleted text. Both were run.

**Recommended fix**

```diff
@@ sendPushes
-  if (!stillDue()) return
   await sendToExpo(
     churchId,
     messages.filter((message) => owned.has(message.to)),
+    stillDue,
   )
@@ sendToExpo
-async function sendToExpo(churchId: string, messages: ExpoPushMessage<object>[]): Promise<void> {
+async function sendToExpo(
+  churchId: string,
+  messages: ExpoPushMessage<object>[],
+  stillDue: () => boolean,
+): Promise<void> {
   for (let start = 0; start < messages.length; start += EXPO_BATCH_LIMIT) {
+    if (!stillDue()) return
     const batch = messages.slice(start, start + EXPO_BATCH_LIMIT)
@@ the mixed-project resend
     for (const group of groups) {
+      if (!stillDue()) return
       const again = await postToExpo(churchId, group)
```

**Remediation brief**

- **Design intent:** A message's pushes leave the channel object on the `alerting` chain, after the directory names the targets and the registry names the devices the church still owns. `stillDue` reads the stored row in the same object, so it is synchronous and cheap. A request already sent cannot be recalled. Every request not yet sent must be.
- **Full surface:** `apps/server/src/expo-push.ts:218` (the check that moves), `:219` (the only call of `sendToExpo`), `:236-256` (both loops), and the doc comment at `:196-202`, whose "asked once the registry has answered" becomes "asked before each request". The comment at `apps/server/src/channel.ts:1113-1118` should say that a request already sent is not taken back. Add the two push tests from the repro to "a message deleted before its push leaves" in `apps/server/test/push.test.ts`. Drop the over-100 limit from PR #185's text.
- **Must preserve:** the default `() => true`, which `sign-in.ts:212`, `moderation.ts:82` and `birthdates.ts:47` rely on. The registry is still asked first, and its failure still sends nothing and logs. The first request is still not sent when the message was deleted while the registry answered: the first pass of the loop now makes that check, and `push.test.ts` "is not pushed when its author deletes it while the registry says whose devices to push to" pins it. Batches of at most 100 and the split by project stay as they are.
- **If the fix itself fails:** `stillDue` throwing rejects `alert`, which the `alerting` chain already catches and logs, and the next message's pushes still go out.
- **Do not touch:** `postToExpo` and its logging.
- **Proof:** `pnpm --filter @phon/server exec vitest run --config ../../docs/reviews/phon-156/repro/vitest.config.ts --root . -t "Expo answers"` fails both tests now and passes both after.

### 2. An admin's own message, deleted while they send it again, leaves their screen instead of showing as deleted — LOW

- **Location:** `apps/server/src/channel.ts:914-922`
- **Attribution:** pre-existing, exposed. The base already answers `removed` for a message deleted before the repeat arrives (`git show e243281:apps/server/src/channel.ts`, line 904). The branch gives the same answer when the delete lands during the wait, where the base sent the live copy, which was wrong too.
- **Real-world trigger:** an admin's send loses its answer, they send it again, and the message is deleted from another device while the directory answers. That is a very short window, and the marked copy comes back when they open the channel again. LOW for both reasons, though the brief says an admin loses nothing.

**Evidence**

```ts
send(
  ws,
  sent.deleted_at === null
    ? { type: 'message', message: this.ownCopy(sent) }
    : { type: 'removed', messageId: sent.id, clientId: frame.clientId },
)
```

**Failure mode:** The admin's socket gets `updated` with the marked copy, then `removed` for the same message. The app takes the message off the screen (`apps/app/app/channels/[channelId].tsx`, the `removed` branch of `onFrame`), and `mergeHistory` keeps it out of any later history read of that opening (`apps/app/src/channel-messages.ts:55-69`). The frames were run; the app's half was read.

**Recommended fix**

```diff
         let reachable: () => Reader[]
+        let seesDeleted: boolean
         try {
-          reachable = await this.audience(holder.churchId, holder.channelId)
+          const [audience, overseers] = await Promise.all([
+            this.audience(holder.churchId, holder.channelId),
+            this.env.CHURCH_DIRECTORY.getByName(holder.churchId).overseers(holder.churchId, [
+              holder.personId,
+            ]),
+          ])
+          reachable = audience
+          seesDeleted = overseers.includes(holder.personId)
         } catch (error) {
@@
             ? { type: 'message', message: this.ownCopy(sent) }
-            : { type: 'removed', messageId: sent.id, clientId: frame.clientId },
+            : seesDeleted
+              ? { type: 'updated', message: this.ownCopy(sent) }
+              : { type: 'removed', messageId: sent.id, clientId: frame.clientId },
```

**Remediation brief**

- **Design intent:** A repeated send stores nothing and answers its sender alone, so their app can settle the pending send by its client ID. A deleted message goes to an admin marked and to everyone else as `removed`. The app settles a pending send on an `updated` frame that carries the author's client ID (`apps/app/src/pending-sends.ts`, `settleByFrame`), so installed apps need no change.
- **Full surface:** `apps/server/src/channel.ts:901-924` and the `handleSend` doc comment at `:882-886`, the `ClientFrame` and `removed` comments in `packages/api-types/src/index.ts`, `README.md:100`, and an admin author case in `apps/server/test/deleted-messages.test.ts`.
- **Must preserve:** the message is read again after the wait. Someone who is not an admin still gets `removed` with the client ID. A repeat of a live message still echoes the stored copy to its sender alone. `send-delivery.test.ts` pins the last two ("sent again on the same socket", "sent again after its author deleted it").
- **A change to accept:** each repeated send now makes a second call to the directory. When that call alone fails, the sender is told to try again, as when the first one fails. Nothing is stored either way.
- **Do not touch:** `markDeleted`, which already sends each person the right frame.
- **Proof:** `pnpm --filter @phon/server exec vitest run --config ../../docs/reviews/phon-156/repro/vitest.config.ts --root . -t "repeated send"` fails now and passes after.

### 3. Comment hygiene — LOW (aggregated)

- `README.md:39` — "A missing `EMAIL_HASH_KEY` fails `POST /auth/email/code` and `POST /auth/email/session` with an error that names it." → "A missing or empty `EMAIL_HASH_KEY` fails `POST /auth/email/code` and `POST /auth/email/session` with an error that names it, and makes `GET /gifs` and `GET /gifs/trending` answer 502 and log that error." GIF search is on in local dev (`FLAG_OPS_GIF_SEARCH` in `apps/server/wrangler.jsonc`), and the other places that describe the key were updated.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- **A post still running when the Worker gives up on its image** — nothing is awaited between the check of `abandonedImages` and the insert, so either the row is there and the file stays, or the post is refused. A post that reaches the channel after the give-up is refused too.
- **The early returns in `broadcastUpdate` and `handleReaction` skip `reachable()`, which also closes sockets that lost access** — the delete makes its own `audience` call and closes the same sockets. Only a failed directory call in the delete leaves them open, and the next frame closes them.
- **A caller who disconnects while the channel is posting can leave the file** — read as part of the brief's chosen limit on a disconnect during the upload, since the app waits on one request for both. How the runtime treats that disconnect was not checked.
- **A history read or the 201 answer can carry a message deleted a moment later** — the app keeps a message its socket removed out of a later history read, and the brief covers frames and pushes only.
- **GIF search on a Worker Preview, which has no `EMAIL_HASH_KEY`** — the flag is off there and is read first, so it answers 503 as before.
- **`GIF search is unavailable` asserted in the new GIF test** — the same assertion stands elsewhere in that file, and it shows which answer the route took.
- **The 4-second limit in `holdFirst`** — other waits in the suite allow 2 seconds, and no flake was seen.
- **The removed `targets.pushes.length === 0` return** — `sendPushes` returns on an empty list before it asks the registry.

## Minor / nits

- `apps/server/src/channel.ts:916`: `if (sent === null) return` cannot run, since a row is never deleted. If it ever did, the sender would get no answer.

## Test quality

Tests added: 15 cases. Red at the merge-base: 12. Green at the merge-base: 3. Removal tests: none. Tests that cannot fail: none.

The three green ones guard a risk the fix itself brings, that a posted photo loses its file, so the base passes them by never deleting anything. Each goes red when its rule is broken. Keep all three.

| Break                                                            | Result                                                                                    |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| The Worker deletes the file whatever the channel answers         | "stays when the call fails after the message was stored" goes red, both cases             |
| The channel forgets the image it gave up on                      | "is never deleted from under a message the channel stores after the call failed" goes red |
| The channel does not count a deleted message as having the image | The "deleted since" case goes red                                                         |
| The failed R2 delete is logged without its cause                 | Passes. Expect `R2 is unavailable` in the logged line                                     |
| The channel's failed answer is logged without its cause          | Passes. Expect `Durable Object is overloaded.` in the logged line                         |

The last two are optional: the brief asks that the failure is logged, and it is. No test covers an R2 delete that fails after a failed post. The refusal test covers the same `deleteImage`, so a second one would add little.

## Before opening the PR

- **PR #185 is already open** from this HEAD, with CI green.
- **CI readiness:** ready. Both fixes were tried together with the whole server suite.
- **Commit hygiene:** commit this doc with `repro/`. Once the tests from `repro/` are in the suite, the fix commits can point there.
- **Conflict ahead:** PR #183 (`phon-156-message-limit`) conflicts with this branch in `README.md` and `apps/server/src/worker.ts` (`git merge-tree`). Whichever lands second has to keep both the caption check before the upload and the cleanup after it.
- **Likely reviewer asks:** none beyond the findings.

## Verdict

**Not ready to merge until finding 1 is fixed,** or Nick accepts it as a limit and the brief and comments say so. Findings 2 and 3 can follow, though both are small enough to go in the same pass. No CRITICAL and no HIGH.

## Remediation

| Finding | State | Commit    | Proof                                                                                                                                                  |
| ------- | ----- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1       | Fixed | `0ef6560` | The two push tests of `repro/`, now in `push.test.ts`, failed first and pass                                                                           |
| 2       | Open  |           | The window is very short, the marked copy comes back when the channel is opened again, and the fix adds a second directory call to every repeated send |
| 3       | Fixed | `a21e53a` | The README only                                                                                                                                        |

At `0ef6560`, on Node 24: lint and type check pass, 985 and 29 server tests pass, and 332 and 180 app tests pass. `repro/` is not committed: its push tests are in the suite, and its third test belongs to finding 2.
