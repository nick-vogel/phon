# Pre-PR review: phon#208 Read the reports list's channels at the same time

**Branch:** `phon-208-reports-together` vs `origin/main` (merge-base `7d694e1726ec67367b4737b4ab56a645fbf014a4`, "Merge pull request #197 from nick-vogel/phon-193-scratch-tree")
**Reviewed at:** HEAD `bbc672a5dc5fa4d6efc504c4908ba69e9bba10b6` ("phon#208 read the reports list's channels at the same time"), 3 files total, +122 / -18, 0 uncommitted and 0 untracked files
**Reviewed against:** [phon#208](https://github.com/nick-vogel/phon/issues/208), the Reports contract in `README.md`, `AGENTS.md`, `CLAUDE.md`, the global review rules and `.claude/rules/`. Fresh review. No separate brief or prior review for this ticket.
**Date:** 2026-12-30
**Reviewer:** Codex (GPT-6.3 Astra) + verify pass

## What was verified and how

| Check                           | Method                                                                                                                                                                                                                                                                                                             | Result                                                                                                                                                                                                            |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Surface and dependencies        | Compared the working tree with the local merge-base, inspected untracked files and ran `git diff --check 7d694e1`. Checked the server's workspace dependency.                                                                                                                                                      | Clean. The API types resolve directly from source.                                                                                                                                                                |
| Both routes                     | Traced `apps/server/src/worker.ts:296-307` through `apps/server/src/moderation.ts:103-170` and `apps/server/src/channel.ts:615`.                                                                                                                                                                                   | Both lists share the changed reader. A denied opening skips that channel. Both routes still attach messages by channel and message ID in the directory's report order, with the original deleted-message setting. |
| Order of oversight records      | Checked [Cloudflare's stub ordering guarantee](https://developers.cloudflare.com/durable-objects/api/stub/) against `apps/server/src/church-directory.ts:1435-1456,1531`.                                                                                                                                          | Calls through a single stub arrive in order. The directory records the look synchronously before returning. Equal timestamps sort by descending row ID.                                                           |
| Project tests                   | `pnpm test`                                                                                                                                                                                                                                                                                                        | Passed. Server 1,011 integration and 30 Node tests. App 384 Node and 241 Jest tests. The app runner warned about layout events and forced one worker to exit during teardown.                                     |
| Type checks and lint            | `pnpm typecheck` and `pnpm lint`                                                                                                                                                                                                                                                                                   | Passed. The one lint warning, unused `syncCalls` in `docs/reviews/phon-192/repro/process-async.cjs:34`, is present at the merge-base.                                                                             |
| Public repository               | `pnpm check:private --range origin/main..HEAD`                                                                                                                                                                                                                                                                     | Passed.                                                                                                                                                                                                           |
| New tests vs base               | In a temporary tree from `node scripts/scratch-tree.mjs`, substituted only `git show 7d694e1:apps/server/src/moderation.ts`. Ran the two new tests with `pnpm --filter @phon/server exec vitest run test/reports.test.ts -t 'reads a channel while another waits\|records the looks at several private channels'`. | The serial implementation failed the overlap assertion at line 398. The order check passed on the serial implementation. This covers the entire production diff without a second Git checkout.                    |
| Order test sensitivity          | In that temporary tree, switched back to the branch implementation and obtained a fresh directory stub for each concurrent opening. Ran the order test alone.                                                                                                                                                      | The assertion at line 426 failed. The log showed care, elders, staff instead of staff, elders, care. Both new tests passed with the branch code.                                                                  |
| Slow message read on each route | Exercised both routes in the temporary tree with four reports across three private channels. Held the first channel's message read open, observed the other two finish, then released it. Checked the recorded looks and each returned channel, message ID and body against the posted messages.                   | Both probes passed alongside all 30 report tests. Each route logged three looks in the expected order, read the repeated channel once and returned all four messages in order.                                    |

**Overall:** The first channel can still be waiting when the other two finish. Both routes preserve report order and record each required private-channel look before reading its messages. These checks exercise the local Worker runtime and make no claim about deployed latency.

## Approach decisions

- Start the independent channel reads together, following `apps/server/src/read-markers.ts:30`. Keep all openings on one directory stub in first-seen channel order. Each read waits for its own opening.
- Use the directory's report array for display order. The completion order of message reads can vary.

## Confirmed Issues

None.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- **The ordering test also passes on the base.** The issue explicitly requires retaining that order. The separate-stub experiment broke it under concurrent reads and the test caught the reversed log.
- **The first test gets its comparison response from the same route.** That comparison checks consistency across schedules. Its independent assertion that staff is read while general is still held failed on the base. The extra route probes also checked the actual messages against their original inputs.
- **Root instruction files coexist.** `CLAUDE.md` contains only `@AGENTS.md`, so both point to the same rules.

## Minor / nits

None in the changed files.

## Test quality

Two tests added. One passed against the base and failed on a relevant ordering regression. Neither is a removal test or a tautology. The first delays a directory opening and observes the actual message reads. The second reads the stored oversight log through the real route. Keep both.

## Before opening the PR

- Tests, type checking, lint and the range privacy check passed. The warnings above are outside the changed files.
- No implementation changes or additional test fixtures are needed. The temporary probes were removed.

## Verdict

Ready to open a PR as-is. Zero critical, high, medium or low findings. No follow-up tickets or remediation required by this review.
