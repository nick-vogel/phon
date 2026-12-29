# Pre-PR review: phon#156 three server faults (adversarial)

**Branch:** `phon-156-server-faults` vs `origin/main` (merge-base `e243281e9a461e549af774c10320bf6f7a391df8`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `eba09810d3e3026de848cea99db911884be1be98` (phon#156 pre-PR review 4) + 0 files with uncommitted changes, 18 files total, +953 / −98
**Reviewed against:** the brief for this ticket (three server faults, six acceptance criteria), the epic phon#156, `.claude/rules/testing.md` and `.claude/rules/public-repository.md`. The findings of reviews 3 and 4 were not used. Only the header of review 4 was read, for the format.
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), adversarial pass

## What was verified and how

Ten attacks were executed, all against the real Worker, channel object, church directory and storage of the server test runtime. Nine of them lived in a scratch file that is now deleted. The one that broke is preserved under `repro/`.

| Check                                                              | Method                                                                                  | Result                                                                                    |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Setup: server suite at HEAD                                        | `pnpm exec vitest run` in `apps/server`                                                 | 46 files, 985 tests pass. The `node --test` half of the package's test script was not run |
| Setup: private terms and addresses                                 | `pnpm check:private`, with the repro in the tree                                        | exit 0                                                                                    |
| 1. An admin's own message is deleted while they send it again      | `repro/admin-repeat.test.ts`: real frames, folded by the app's own reducers             | **Broke**, 2 of 2 cases                                                                   |
| 2. A photo's post waits behind another send when it is given up on | Worker's call failed while the channel was held on the earlier send                     | Held: refused before it is stored, no file, no message                                    |
| 3. The channel object is reset while the photo's post waits        | `state.abort()` during the held post gate, no stand-in for the Worker's calls           | Held: no file, no message                                                                 |
| 4. The channel object is reset right after the photo is stored     | `state.abort()` after the post answered, then the real `abandonImage` on the new object | Held: message and file both there                                                         |
| 5. The message INSERT itself fails                                 | A SQL trigger that aborts the INSERT                                                    | Held: no file, and the next photo posts with 201                                          |
| 6. The post fails, and then the delete of its file fails too       | R2 stand-in whose `delete` throws                                                       | Held: the caller gets the first failure, one log line                                     |
| 7. An unpin lands while the pin waits                              | Directory held during the pin                                                           | Held: the last frame shows no pin                                                         |
| 8. A push is queued behind a deleted one                           | Registry held during the first message's pushes, first message deleted                  | Held: only the second message is pushed, to both devices                                  |
| 9. Email hashes changed by the move to `keyed-hash.ts`             | Compared with `openssl dgst -sha256 -hmac` for a code and for an address                | Held: equal to both                                                                       |
| 10. The order of GIF search's answers with an empty key            | Empty query, unknown person, flag off                                                   | Held: 400, 404 and 503                                                                    |
| The recommended fix for finding 1                                  | Applied in a scratch copy of HEAD outside the repository                                | Repro passes 2 of 2, server suite passes 985 of 985, `tsc -p .` is clean                  |

**Overall:** The photo, push and keyed-hash changes held against every attack run. One acceptance criterion breaks at its letter: an admin can lose the marked copy of their own deleted message from an open screen. It needs a narrow timing, nothing stored is lost, and reopening the channel brings it back.

## Confirmed Issues

### 1. An admin whose own message is deleted while they send it again loses the marked copy — LOW

- **Location:** `apps/server/src/channel.ts:921`
- **Attribution:** pre-existing, exposed. The base already answered a repeated send of a deleted message with `removed`, whoever sent it (`git show e243281e9a461e549af774c10320bf6f7a391df8:apps/server/src/channel.ts`, lines 900 to 905). Commit `03419a4` (phon#156 keep a message deleted during a wait off the screen) moved the read after the wait, so a delete during the wait now reaches that answer too. At the base the same timing was also wrong, in another way: the repro run on the base source leaves the message on the admin's screen with no deleted mark.
- **Real-world trigger:** an admin's send gets no answer for 15 seconds, so the app shows it as not sent, though the server stores it. The admin taps Send again. While the channel waits on the directory for that repeat, a chat admin removes the message, or the admin deletes it on another device. The window is one directory call, so this is rare. A delete that reaches the admin's screen before the repeat settles the send, so no repeat follows it.
- **Severity reason:** LOW. The path is real but narrow, the loss is one mark on one open screen, the stored message and the history answer are right, and reopening the channel shows it again. It touches no sign-in, permission, stored data or secret.

**Evidence**

```ts
const sent = this.sentBefore(holder, frame.clientId)
if (sent === null) return
send(
  ws,
  sent.deleted_at === null
    ? { type: 'message', message: this.ownCopy(sent) }
    : { type: 'removed', messageId: sent.id, clientId: frame.clientId },
)
```

**Failure mode**: the admin's socket gets `message`, then `updated` with the deleted mark, which is the delete's own frame, then `removed` for the same message. The app takes the message out of view. It also records the ID as removed, so the next history read on that opening of the screen leaves it out, though the server's history still holds it, marked. The criterion says "An admin who may still see deleted messages loses nothing."

**Recommended fix**: ask the directory whether the sender sees deleted messages in the same wait, and send such a sender the marked copy as `updated`.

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
+          seesDeleted = overseers.length > 0
         } catch (error) {
```

```diff
           sent.deleted_at === null
             ? { type: 'message', message: this.ownCopy(sent) }
-            : { type: 'removed', messageId: sent.id, clientId: frame.clientId },
+            : seesDeleted
+              ? { type: 'updated', message: this.ownCopy(sent) }
+              : { type: 'removed', messageId: sent.id, clientId: frame.clientId },
```

**Remediation brief**

- **Design intent:** a deleted message's row is kept. Someone who sees deleted messages gets it as `updated` with its `deleted` mark, and everyone else gets `removed`. `markDeleted` follows that rule through the directory's `overseers`, and the repeated send does not. The row must be read after the last wait, so the content sent is what stands at that moment. The app settles a pending send on an author's own `updated` that carries the client ID (`settleByFrame`, `apps/app/src/pending-sends.ts`), so the app needs no change.
- **Full surface:** `apps/server/src/channel.ts:902` to `:923` (the repeated send). Its doc comment above `handleSend` at `:888`, `README.md:100`, and `packages/api-types/src/index.ts:161` each say a repeated send of a deleted message gets `removed`, so each needs the exception for a sender who sees deleted messages. The symmetric place is `markDeleted` at `apps/server/src/channel.ts:645`, which is already right.
- **Must preserve:** a sender who does not see deleted messages still gets `removed` with the client ID, pinned by "sent again after its author deleted it" in `apps/server/test/send-delivery.test.ts` and "does not come back when its author was sending it again" in `apps/server/test/deleted-messages.test.ts`. The repeat is never stored a second time. A socket that lost the channel gets nothing. The row is read after the wait. When either directory call fails, the sender is told "The message was not sent. Try again.", the send stays unanswered in no other way, and a later try gets the right answer. The fix adds one directory call to each repeated send and none to a first send.
- **Do not touch:** the early returns on a deleted message in `broadcastUpdate` and `handleReaction`, which held (see the dismissals on pins and reactions).
- **Proof:** from the repo root, `pnpm --filter @phon/server exec vitest run --config ../../docs/reviews/phon-156/repro/vitest.config.ts --root .` fails 2 of 2 now and must pass 2 of 2 after. Move the case into `apps/server/test/deleted-messages.test.ts` as the lasting test.

## Reviewed and Dismissed

- held: a photo's post queued behind another send and then given up on. Executed as attack 2: no file and no message.
- held: a reset of the channel object while the photo's post waits. Executed as attack 3: no file and no message.
- held: a reset right after the photo is stored. Executed as attack 4: the message keeps its file.
- held: an INSERT that fails inside the channel. Executed as attack 5: the file is deleted and the channel goes on posting.
- held: a failed delete of the file after a failed post. Executed as attack 6: the first failure reaches the caller.
- held: an unpin during a pin's wait. Executed as attack 7: the update carries the message as it stands, with no pin.
- held: a live message queued behind a deleted one's pushes. Executed as attack 8: its pushes leave.
- held: changed email hashes. Executed as attack 9: a code and an address hash as `openssl` hashes them.
- held: a changed order of GIF search's refusals with no key. Executed as attack 10: 400, 404 and 503 as documented.
- cleared: a KLIPY hash equal to a stored email hash. `apps/server/src/session.ts:14` allows no space in a church ID and `apps/server/src/email-sign-in.ts` accepts only six digits as a code, so no email text can start with `klipy customer:`.
- cleared: two people given one KLIPY ID. `apps/server/src/session.ts:14` allows no colon in a church ID, so the church and person parts cannot shift into each other.
- cleared: a message deleted between its INSERT and its first broadcast. `apps/server/src/channel.ts:1022` onward awaits nothing until the broadcast is done.
- cleared: a report push that carries a deleted message's text. `apps/server/src/expo-push.ts`, `reportPushMessages`, sends the channel's name and IDs only.
- cleared: a reaction lost from an admin's marked copy. `apps/server/src/channel.ts`, `markDeleted`, reads the reactions in the same step as the delete, after any reaction already stored.
- cleared: a socket left open after its holder lost the channel, since an update that is dropped no longer walks the sockets. `markDeleted` asks the directory again and closes them. When that call fails too, the next frame does.
- cleared: an empty push list, whose early return was removed from `alert`. `apps/server/src/expo-push.ts:209` returns before the registry is asked.
- cleared: an image ID given up on that blocks a later photo. `apps/server/src/worker.ts:566` makes a new random ID for every post.
- not run: a caption over SQLite's size limit. A 3 MB caption was stored with 201 in the test runtime, so the attack never reached the limit. Attack 5 covers the same path with a failing INSERT.
- not run: a real R2 or network failure on the deployed Worker. This pass has no deployed environment.

## Verdict

One proven break, LOW: finding 1, a follow-up and not a merge blocker. No CRITICAL, HIGH or MEDIUM break. Nothing found here blocks the pull request.

The test in `repro/` is not committed. It fails until finding 1, which is finding 2 of review 3, is fixed.
