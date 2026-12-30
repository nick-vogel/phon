# Pre-PR review: phon#214 Signed-in launch re-check (adversarial)

**Branch:** `phon-214-launch-together` vs `origin/main` (merge-base `8376dd3`, "Merge pull request #216 from nick-vogel/phon-213-icon-imports")
**Reviewed at:** HEAD `01a5caf8d5fb227d9dec984f86d28601d9105bb1` ("Merge remote-tracking branch 'origin/main' into phon-214-launch-together"), clean at start, 14 files total, +614 / -39
**Delta under review:** The two fixes for `docs/reviews/phon-214/pre-pr-review-2.md`, 6 files, +148 / -25
**Reviewed against:** phon#214 and the two MEDIUM findings in review 2
**Date:** 2026-12-30
**Reviewer:** GPT-6.3 Astra (high), adversarial pass

The commit search and the closure table agree. The scope is limited to these commits.

1. `4bd5b11` "phon#214 pre-PR review 2 finding 1: a tap for a removed channel left its row on screen" changed `apps/app/app/index.tsx`, `apps/app/src/api/client.ts`, `apps/app/src/open-tapped-push.ts` and `apps/app/test/router/tapped-push.test.tsx`.
2. `0b90535` "phon#214 pre-PR review 2 finding 2: the member read at the start outlived an unseen notice" changed `apps/app/src/oversight-notice.ts` and `apps/app/test/router/slow-network.test.tsx`.

## What was verified and how

| Check                             | Method                                                                                                                                                                                    | Result                                                                                                                                                                    |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Checkout and scope                | Checked both origins, compared AGENTS.md, verified commit objects and read each fix diff                                                                                                  | Both checkouts name nick-vogel/phon and the instructions match. The later merge changed only icon imports in the six files.                                               |
| Same inputs before and after      | Made a temporary tree at each fix's parent with `node scripts/scratch-tree.mjs --at`. Used the two router test files from HEAD in each tree and ran the command below in all three trees. | 57 of 65 passed before fix 1, 61 before fix 2 and 65 at HEAD. Every case that passed on either parent passed at HEAD.                                                     |
| 1. Removed private channel        | Ran `repro/tap.test.tsx` and the launch cases in `tapped-push.test.tsx`                                                                                                                   | Held. Before fix 1 the probe saw two rows instead of one. At HEAD only Fresh remained, in either response order. First opening the list from Settings made a new request. |
| 2. Changed role during the notice | Ran both `repro/notice.test.tsx` cases and both corresponding `slow-network.test.tsx` cases                                                                                               | Held. All four failed before fix 2. At HEAD New channel appeared after acknowledgement for both an unseen notice and a failed check.                                      |
| Project suite                     | `pnpm test` at HEAD                                                                                                                                                                       | Passed 384 app unit, 255 router, 1,013 server integration and 30 server unit tests. Jest forced a worker to exit after the run.                                           |
| Worker warning                    | Ran `tapped-push.test.tsx`, `tapped-push-cold-start.test.tsx` and `slow-network.test.tsx` together with `--runInBand --detectOpenHandles`                                                 | All 63 passed. No open handle was reported in these suites. The full run's warning remains unattributed.                                                                  |

The comparison used this command from each tree's root.

```sh
pnpm --dir apps/app exec jest --runInBand --roots . ../../docs/reviews/phon-214/repro --modulePaths "$PWD/apps/app/node_modules" --testMatch '**/repro/*.test.tsx' '**/test/router/tapped-push.test.tsx' '**/test/router/slow-network.test.tsx' --verbose
```

**Overall:** The fallback list drops the removed channel even when the launch answer arrives last. A member who sees the notice gets current permissions after acknowledgement. The router tests use the app's fake server and notification delivery.

## Prior-review closure

2 fully fixed, 0 partially fixed, 0 untouched. Finding 1 closed in `4bd5b11` and finding 2 closed in `0b90535`. Both remain closed after the merge.

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: 1. The tap probe and all five launch cases passed. A later list request still won and a push over another screen kept its badge.
- held: 2. Both notice outcomes refreshed the member and channels. The seen path still shared its first read, and a late member answer did not replace a newer one.

## Verdict

No proven break. 0 CRITICAL, 0 HIGH, 0 MEDIUM, 0 LOW. Neither finding remains a merge blocker.
