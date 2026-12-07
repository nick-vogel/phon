# Pre-PR review: phon#47 GlitchTip crash reports (adversarial)

**Branch:** `phon-47-glitchtip-crash-reports` vs `origin/main` (merge-base `1e19002eea7c50e910ee650d285a79a28d1e6fa4`, Merge pull request #60 from nick-vogel/phon-54-rollback-workflow)
**Reviewed at:** HEAD `691a5fbf28c7a83480e3c37117f1a760c3ede4f0` (Merge remote-tracking branch 'origin/main' into phon-47-glitchtip-crash-reports), 14 files, +833 / -5
**Reviewed against:** phon#47 acceptance criteria, `AGENTS.md`, `.claude/rules/public-repository.md`
**Date:** 2026-12-07
**Reviewer:** Claude Sonnet 5.5 (medium), adversarial pass

## What was verified and how

| Check                                                                                             | Method                                                                             | Result                              |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------- |
| Setup: suites on branch head                                                                      | `pnpm test` in `apps/app` (node tests and jest)                                    | held: 32 suites, 61 tests pass      |
| 1. A report from an event carrying `request`, `tags`, `transaction`, `server_name` and `logentry` | jest in the repo's environment, real SDK, the report read from the `fetch` it made | cleared: see Reviewed and Dismissed |
| 2. An unencoded query with a space in an error message                                            | same harness                                                                       | cleared                             |
| 3. A path segment with no digit (a slug or name)                                                  | same harness                                                                       | cleared                             |
| 4. A thrown string or object with free text                                                       | same harness                                                                       | cleared                             |
| 5. A malformed, blank or newline-suffixed DSN, and a second `startCrashReporting()`               | jest, real SDK                                                                     | held: 5 of 5 did not throw          |
| 6. Breadcrumb with a non-HTTP URL and a query                                                     | same harness                                                                       | held: the query is dropped          |
| 7. Crash drill link in a build without the drill, with odd casing or trailing slash               | read: `app/+native-intent.ts`, `test/native-intent.test.ts`                        | cleared                             |
| 8. EAS profile leaking the drill into `preview` or `production`                                   | read: `eas.json`, `test/release-config.test.ts`                                    | cleared                             |
| 9. Crash drill on a cold start before `Sentry.init` has run                                       | needs a Simulator build                                                            | not run                             |

**Overall:** No attack produced a wrong result that the app can reach. The scrub holds against what the app's own code sends: the client's errors, its encoded GIF query, and opaque IDs. The weaker spots (fields the scrub never touches, free-text thrown values, slugs) need the app to put a person's words there, and nothing in `apps/app/src` does.

## Confirmed Issues

None. No attack ended as Broke.

## Reviewed and Dismissed

- cleared: an event with `request.url`, `request.query_string`, `request.headers.Cookie`, `tags`, `transaction`, `server_name` and `logentry` comes out with those fields intact (the jest run showed them in the report). `withoutPersonalContent` at `apps/app/src/crash-reporting.ts:73` deletes only `user`, `extra` and `contexts.device.name`. The app never sets any of the others: `git grep -n 'Sentry\.' apps/app/src apps/app/app` finds only `Sentry.init`, and the SDK's own integrations filled `request` with an empty URL and a user agent only. Becomes a break if a later change calls `Sentry.setTag`, `setContext` or `captureEvent` with a person's content. A follow-up could scrub those fields by allowlist.
- cleared: `GET /gifs?q=birthday cake answered 500` leaves `cake`, because the regex's `\S*` stops at the space (`apps/app/src/crash-reporting.ts:97`). `searchGifs` at `apps/app/src/api/client.ts:325` always uses `encodeURIComponent`, so a space is `%20` and the whole query is consumed.
- cleared: `/channels/youth-leaders/messages answered 500` keeps `youth-leaders`, since only segments with a digit become `:id`. Every ID-bearing path in `apps/app/src/api/client.ts` (lines 190, 202, 215, 231, 244, 284, 299) takes an opaque ID, not a name.
- cleared: `captureException('jamie@example.com said bring cake')` keeps the text, since the scrub reads paths, not prose. The app's thrown messages are built from a path and a status (`apps/app/src/api/client.ts:93,96,120,123,124,316`), and `String(error)` of a network failure carries no message text.
- held: `startCrashReporting()` with `not a dsn`, a blank DSN, a DSN with no key, a DSN with a trailing newline, and a second call, ran in jest and none threw, so a bad EAS value cannot crash the launch from `app/_layout.tsx`.
- held: a `fetch` breadcrumb with URL `phon://channels?token=abc` came out as `phon://channels` with the method and status only.
- cleared: `phon://crash-drill` in a build without `EXPO_PUBLIC_CRASH_DRILL=on` passes through to the router (`app/+native-intent.ts:35`), pinned by `test/native-intent.test.ts` ("only in a build with the drill on"). Casing variants do not match the route, and the router is case-sensitive too.
- cleared: only `preview-simulator` sets the drill (`apps/app/eas.json`), pinned by `test/release-config.test.ts` ("the Simulator build of the preview only"). An EAS environment variable of the same name is the maintainer's own to set.
- not run: whether a cold start on `phon://crash-drill` reaches `crashTheApp()` before `startCrashReporting()` runs in `_layout.tsx`, so the first drill might crash with no report. It needs a native build in a Simulator, and the plain script cannot load the SDK's native layer. Check by running the drill on a cold start in the `preview-simulator` build, as phon#47's proof step already does.

## Verdict

No proven break. No merge blocker and no follow-up from this pass. The one open question is attack 9, which the ticket's own Simulator proof step covers.
