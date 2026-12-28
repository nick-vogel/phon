# Pre-PR review: phon#163 Cut the server source nothing needs (adversarial)

**Branch:** `phon-163-server-source` vs `origin/main` (merge-base `5bef83c`, Merge pull request #176 from nick-vogel/phon-quiet-hours-text)
**Reviewed at:** HEAD `00ba566` (phon#163 pre-PR review 10) + 0 files with uncommitted changes, 43 files total, +689 / −604
**Reviewed against:** phon#163 (its acceptance criteria and "What must stay true"), `.claude/rules/testing.md`, `.claude/rules/public-repository.md`
**Date:** 2026-12-28
**Reviewer:** Claude Opus 5.6 (high), adversarial pass

## What was verified and how

Every run below was in a scratch copy of this worktree outside the repository. "Base" is the source at `5bef83c` and "head" is the source at `00ba566`. A side-by-side probe gave both the same input in one workerd runtime and compared the answers, with IDs and times masked.

| Check                                            | Method                                                                                                                                               | Result                                                                                           |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Setup: server suite                              | `vitest run` in two shards, `node --test` for `test/config` and `test/unit`                                                                          | 1,012 and 28 pass                                                                                |
| Setup: app suite                                 | `node --test`, and Jest on the two router files the branch changes, not the whole Jest suite                                                         | 342 and 35 pass                                                                                  |
| Setup: types and lint                            | `pnpm typecheck` in `apps/server` and `apps/app`; `biome check` on the server's `src` and `test`, and `packages`                                     | Pass                                                                                             |
| Setup: private terms                             | `node scripts/check-private-terms.mjs --range origin/main..HEAD`                                                                                     | Exit 0                                                                                           |
| 1. Base's own server tests against head's source | Base's `test/` over head's `src/`, with the moved `REGISTRY_NAME` import repointed                                                                   | Held: 18 tests fail, and all pass once the three dropped fields are put back                     |
| 2. Directory answers                             | 28,368 calls to 22 methods, base and head, over 12 kinds of person, 42 channels and two role layouts                                                 | Held: 0 differences                                                                              |
| 3. Channel reads                                 | 51 calls to `messagesById`, `message`, `history` and `ownCopy`, base and head                                                                        | Held: 0 differences                                                                              |
| 4. Every route                                   | 7,740 requests through base's and head's Worker, over 5 callers, 6 methods and up to 7 bodies                                                        | Held: 0 differences in status, headers or body                                                   |
| 5. JSON body reader                              | 20 bodies under 2 content types, and a body already read                                                                                             | Held: 0 differences                                                                              |
| 6. Planning Center rate limits                   | 6 scripted answers, waiting and not waiting                                                                                                          | Held: same results, call counts and waits. A 429 with no headers ran only without waiting        |
| 7. Names from Groups                             | 7 shapes of name, and a person missing from the answer                                                                                               | Held: 0 differences                                                                              |
| 8. A church no one seeded                        | 7 directory methods on an empty object                                                                                                               | Held: no wrong answer, and no table is created                                                   |
| 9. Malformed @mentions                           | 19 `mentions` values over the socket, 7 over the image route                                                                                         | Held: only `[]` and `["ana"]` were stored                                                        |
| 10. The dropped wire fields                      | `git log --all -G` over `apps/app/src`, `git grep` over `apps/app` at each server release tag, and a read of the older commit that built the screens | Held: only tests ever named them                                                                 |
| 11. Tests removed                                | Test and describe titles in `apps/server/test` and `apps/app/test`, base against head                                                                | Held: none removed, three added                                                                  |
| 12. Merge with the open pull requests            | `git merge-tree` with #178 (`bbc6eea`) and #175 (`7bb5bb1`), then tests and types on each merged tree                                                | Held: no conflict. #178: 970 and 29 server tests pass. #175: types and the two router files pass |

Probes 2, 3 and 4 were also run against a deliberately broken copy (a minor may create channels, another message's reactions, a missing `reports` route). Each went red.

**Overall:** No attack produced a wrong result. The only difference a caller can see is the one the branch declares: `adminId`, `reporterId` and `requestedAt` are gone from three answers, and no version of the app found here read them.

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: base's server tests against head's source. The 18 failures were in `birthdate-entry`, `failed-eviction`, `moderation`, `oversight` and `reports`. With only the three fields restored in the scratch source, all 135 tests in those files passed.
- held: `church-directory.ts`, one query in place of several (`channelOf`, `countsOf`, `knows`, `creatableFor`). Ran 28,368 paired calls, with a person who turns 18 today and one who does tomorrow, a minor admin and a minor chat admin, an admin and a chat admin who are on no team, a person who left, an unknown role and an unknown channel kind, another church's ID, and the last admin's demotion.
- held: `channel.ts`, messages read by ID. Ran an empty list, repeated IDs, a deleted message, quotes, a NUL, `__proto__`, and 20,000 unknown IDs beside the real ones, with reactions and pins, for the wrong church and the wrong channel too.
- held: `worker.ts`, the two answers removed as unreachable. Ran each channel and message route with an unknown last part and with each wrong method.
- held: `sign-in.ts` and `connect.ts`, the shared `start`. The route run covers all three start routes with good and missing parameters, and a `scope` the caller adds is ignored as before.
- held: `http.ts`, `readJsonObject`. Ran empty, scalar, array, repeated key, byte order mark, invalid UTF-8, UTF-16 bytes and deep nesting.
- held: `planning-center.ts`, `waits` in place of `retries` and `pace`. Ran the limit reached, a 429 once and forever, a 429 with no headers, a 401 and a 500.
- held: `small-groups.ts`, the shared `personName`. Ran missing, blank, padded, numeric and null name parts.
- held: an empty directory. `alertTargets` threw "no such table" on base and answers no pushes on head. The post gate refuses first, so no send reaches it.
- held: `channel.ts`, the guard removed from the stored mentions column. Every malformed list was dropped before the write, since `keptMentions` in `church-directory.ts:2943` admits only strings that name reachable people.
- held: the dropped wire fields against older app code.
- held: every test the branch started from is still there by title.
- held: the merge with #178 and #175, at the commits named above.
- cleared: `channel.ts:837` and `channel.ts:588`, a reaction landing between the read of a row and its reactions. Both reads are synchronous SQL in one Durable Object, with no `await` between them.
- cleared: `channel.ts:225`, `closeLost` now swallows a close that throws. The socket was accepted at `channel.ts:218`, and the 404 follows either way.
- cleared: `expo-push.ts:113`, the shared push builder. All four builders wrote the same `sound` and `priority` on base, and base's push, connect, report and birthdate tests pass on their text, data and level.
- cleared: `small-groups.ts:86`, a Groups person with a `full_name`, which the shared `personName` would now prefer. The read names its fields, and `full_name` is not one of them.
- cleared: `roster-sync.ts`, one failed sweep stopping the next. Each call has its own `try`, and the branch's new test holds it.
- cleared: `gifs.ts`, a changed KLIPY customer ID. The hash input is the same string, and the branch's new test pins the value.
- cleared: `church-registry.ts`, the dropped `REGISTRY_NAME` export. No file in the tree imports it from there, and the types pass.
- cleared: `wrangler.jsonc` and `README.md`. Only comments and prose changed.
- cleared: clipped text in the app. The branch changes no screen.
- not run: a real phone, or the deployed Worker. This pass started no device and called no deployed server.

## Verdict

No proven break. Nothing found here blocks the merge.
