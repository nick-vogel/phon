# Pre-PR review: phon#46 minimum app version (adversarial)

**Branch:** `phon-46-minimum-app-version` vs `origin/main` (merge-base `c98ad3922d29140678e3147311d6c2097405b54a`)
**Reviewed at:** HEAD `2ed0ea3c99c4e2024de1b8939ec9b3727f01f953` (phon#46 Code review 2: name the third path around the fake fetch, point the var at flags.ts, and name the 426 message check for what it sets), clean tree, 34 files, +951 / −97
**Reviewed against:** phon#46 and its acceptance criteria, `AGENTS.md`, `.claude/rules/public-repository.md`
**Date:** 2026-12-05
**Reviewer:** Claude Sonnet 5.5 (medium), adversarial pass

## What was verified and how

| Check                                   | Method                                                                                                             | Result                         |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------ |
| Server suites on head                   | `cd apps/server && pnpm exec vitest run test/app-version.test.ts test/flags.test.ts`                               | 17 passed                      |
| App suites on head                      | `cd apps/app && pnpm exec jest`, and `node --test test/update-required.test.ts test/channel-socket-events.test.ts` | 58 jest passed, 15 node passed |
| Semver compare and parse, 16 edge cases | `node --experimental-strip-types` script importing `apps/server/src/app-version.ts`                                | held, see below                |
| Header edge values at the refusal       | same script, `refuseOutdatedApp` with padded, repeated and absent versions                                         | held                           |

**Overall:** No attack broke the branch. The version comparison, the header handling and the app's 426 paths held under every input tried. Nothing blocks the PR.

## Confirmed Issues

None.

## Reviewed and Dismissed

- held: pre-release ordering, 9 vs 10, text vs number, `alpha` vs `alpha.1`, `rc.1` vs release, case (`a` vs `B`), `x-y` vs `x`: ran 11 compare cases through `compareAppVersions`, all matched semver precedence.
- held: a number past safe integers (`99999999999999999999.0.0` vs `...98`) compared right, and `1.9.0` below `1.10.0`.
- held: build metadata ignored (`1.0.0+a` equals `1.0.0+b`).
- held: malformed headers (`1.0`, `v1.0.0`, trailing newline, full-width digits, leading zero, `0.9.0,0.9.0` as a joined duplicate header) all pass, as the ticket says; a padded `0.9.0` is trimmed by `Headers` and refused with 426.
- held: below the minimum, `refuseOutdatedApp` answers 426 with the `update-required` body; ran against a minimum of `1.0.0`.
- cleared: `apps/server/src/flags.ts:46`, a `MIN_APP_VERSION` that is not a string, or not semver (`"v1.2.0"`, a number), reads as no minimum, by `typeof` and `parseAppVersion` returning null; the committed value is guarded by `test/app-version.test.ts`.
- cleared: `apps/server/src/worker.ts:72`, the check runs first in `fetch`, so the caller limits, public routes and the socket upgrade all see it; the Durable Object calls at `worker.ts:395` are internal and never carry the app's header.
- cleared: `apps/app/src/api/images.ts:65`, the GIF download goes to an external URL, not the Worker, so it needs neither the header nor the 426 watch.
- cleared: `apps/app/src/ui/avatar.tsx:54` and `apps/app/src/gif-picker.tsx:187`, the images load from Planning Center and the GIF provider, with no Worker route (no avatar route in `worker.ts`).
- cleared: `apps/app/src/update-required.ts:58`, `\b426\b` cannot match inside a channel or image ID in a failure message, since IDs are `crypto.randomUUID()` (`church-directory.ts:515`) and no 4-hex-digit group in a UUID is `426` on its own; `update-required.test.ts` also pins `4260`.
- cleared: `apps/app/app/_layout.tsx` `launching`, a 426 that arrives before the session loads skips the session wait and still waits only for the appearance, which settles on failure.
- cleared: `apps/app/src/api/client.ts:84`, `call` keeps its 401 handling and a 426 only sets the state, so a refused app is never signed out.
- cleared: `apps/app/src/api/channel-socket-events.ts:47`, a close after the socket opened never reads the reason, so a late "426" in a normal close reason cannot flip the app.
- cleared: `apps/app/app.json`, `version` is `1.0.0`, a full semver string, so the native version the app sends parses (a two-part `1.0` would silently pass every check).
- not run: the Simulator demo from the acceptance criteria, which needs the Device panel, a running local Worker and a build; this pass works alone and read-only. Run it before the PR merges.

## Verdict

No proven break. 0 CRITICAL, 0 HIGH, 0 MEDIUM, 0 LOW. Ready to open the PR once the Simulator demo from the ticket is recorded.
