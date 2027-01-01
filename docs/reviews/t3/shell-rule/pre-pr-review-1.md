# Pre-PR review: t3/shell-rule Tell agents what the shell does with cd, refs and timeout

**Branch:** `t3/shell-rule` vs `origin/main` (merge-base `4728470`, "Merge pull request #231 from nick-vogel/phon-230-own-photo-from-file")
**Reviewed at:** HEAD `14daccb` ("Tell agents what the shell does with cd, refs and timeout") + 0 files with uncommitted changes, 2 files total, +29 / −0
**Reviewed against:** `docs/reviews/t3/shell-rule/brief.md`, `AGENTS.md`, `CLAUDE.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, `.claude/rules/waiting.md`, and the global rules in `~/.claude/rules/` and `~/.claude/docs/review/rules/`
**Date:** 2026-12-31
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass

## What was verified and how

| Check                                                             | Method                                                                                                                                                                                                                                                                                                    | Result                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Private terms                                                     | `pnpm check:private --range origin/main..HEAD` and full-tree `pnpm check:private`                                                                                                                                                                                                                         | exit 0                                                                                                                                                                                                                                                                                                                                                                                                               |
| Lint                                                              | `pnpm lint` (`biome check .`) and `npx biome check docs/reviews/t3/shell-rule/repro/perl-timeout.mjs`                                                                                                                                                                                                     | exit 0, 603 files checked (1 pre-existing warning in untouched `docs/reviews/phon-192/repro/process-async.cjs:34:9`); repro script clean (0 errors, 0 warnings)                                                                                                                                                                                                                                                      |
| Typecheck and full test suites                                    | not run                                                                                                                                                                                                                                                                                                   | branch adds only two markdown files (`.claude/rules/shell.md` and `docs/reviews/t3/shell-rule/brief.md`) and no code or test files; targeted `pnpm test:scripts` and `apps/app/test/router/channel-composer.test.tsx` runs during command verification passed                                                                                                                                                        |
| Eval harness comparison (`pnpm evals:history`, brief criterion 2) | not run                                                                                                                                                                                                                                                                                                   | `evals/history` and the `evals:history` script do not exist on `t3/shell-rule` or `origin/main` (they live on sibling branch `t3/history-evals-harness` and require live `claude -p` sessions)                                                                                                                                                                                                                       |
| Rule command 1: `(cd apps/app && npx jest gif)`                   | executed in zsh from repo root; inspected `apps/app/jest.config.js` and `apps/app/test/`                                                                                                                                                                                                                  | subshell preserved caller `pwd`, but Jest printed `No tests found, exiting with code 0` (`Pattern: gif - 0 matches`; `passWithNoTests: true`; `apps/app/test/gif-search.test.ts` runs under `node --test`, not Jest)                                                                                                                                                                                                 |
| Rule command 2: `git show "${ref}:apps/server/src/worker.ts"`     | executed unbraced, double-quoted, and braced forms in zsh across `:apps`, `:AGENTS.md`, `:scripts`, `:tsconfig.base.json`, `:evals`, `:packages`, `:docs`                                                                                                                                                 | unbraced `"$ref:apps/server/src/worker.ts"` mangled to `<cwd>/HEADpps/...` (git rc=128), `"$ref:AGENTS.md"` mangled via `:A`, `"$ref:scripts/foo"` aborted with `zsh: bad substitution`; braced `"${ref}:apps/server/src/worker.ts"` exited 0 on the real file                                                                                                                                                       |
| Rule command 3: `perl -e 'alarm shift; exec @ARGV' 60 <command>`  | executed in zsh against `sleep 5`, `node -e`, `curl` (hung local socket), `sh -c 'sleep 4; echo done'`, `node --test`, `pnpm test:scripts`, `npx jest auth-routing`, `/nonexistent/bin/foo`, and `cd /tmp`; preserved in `docs/reviews/t3/shell-rule/repro/perl-timeout.mjs`                              | single-process commands (`sleep`, bare `node`, `curl`) died at timeout (`rc=142`), **but** child-spawning commands left children running (`pnpm test:scripts` ran 39s / 210 tests on a 1s limit; `npx jest auth-routing` ran 7s / 13 tests; `node --test` left orphaned worker PIDs under PPID 1; `sh -c` blocked stdout capture for 4109ms), and missing binaries or builtins exited `0` silently with empty stderr |
| Recommended fixes audit                                           | executed process-group Perl one-liner in zsh against `pnpm test:scripts`, `npx jest auth-routing`, hanging `node --test`, `sh -c 'sleep 4; echo done'`, `echo hello`, `sh -c 'exit 7'`, `sh -c 'kill -9 $$'`, and nonexistent/empty commands; executed `(cd apps/app && pnpm exec jest channel-composer)` | Perl fix ended all child-spawning commands in 1s (`rc=124`, 0 orphaned `node` workers), forwarded exit codes (`0`, `7`, `137`), and failed loudly on missing/empty commands (`rc=2`, `No such file or directory`); `(cd apps/app && pnpm exec jest channel-composer)` passed 1 suite / 28 tests (`rc=0`) and preserved `pwd`                                                                                         |
| Commit metadata, public-repo rules, and overlap check             | `git show --format=fuller HEAD`, em/en-dash grep over diff, `git show t3/session-shell:.claude/hooks/session-shell.sh`, read `.claude/rules/waiting.md`                                                                                                                                                   | GitHub noreply author/committer on `14daccb`, zero private terms/paths/IPs, zero em-dashes or en-dashes, 7 lines / 679 bytes, no overlap with `.claude/hooks/session-shell.sh` (`NO_NOMATCH`) or `.claude/rules/waiting.md`                                                                                                                                                                                          |
| Tautology audit (Phase 4.5)                                       | skipped                                                                                                                                                                                                                                                                                                   | branch adds no tests                                                                                                                                                                                                                                                                                                                                                                                                 |

**Overall:** `.claude/rules/shell.md` is concise, covers the three recurring macOS zsh slips without overlapping `.claude/hooks/session-shell.sh` or `.claude/rules/waiting.md`, and its braced git-ref advice is verified accurate. However, the recommended `perl -e 'alarm shift; exec @ARGV' 60 <command>` timeout idiom fails brief criterion 1 on real repo commands: it kills only the top-level PID (leaving `pnpm`, `jest`, `node --test`, and `sh -c` child processes running and blocking stdout capture past the limit) and exits `0` silently when `exec` fails. Fix Finding 1 (MEDIUM) before opening the PR; Finding 2 (LOW) updates the `(cd apps/app && npx jest gif)` example so it runs a real Jest suite via `pnpm`.

## Confirmed Issues

### 1. `perl -e 'alarm shift; exec @ARGV'` leaves child processes running past the limit and exits 0 silently on `exec` failure — MEDIUM

- **Location:** `.claude/rules/shell.md:7`
- **Attribution:** introduced by `14daccb` ("Tell agents what the shell does with cd, refs and timeout"); `git show 4728470:.claude/rules/shell.md` confirms the file did not exist on `$BASE`.
- **Real-world trigger:** Any agent using the rule's `perl` idiom to time-limit a command that spawns children (`node --test`, `pnpm test:scripts`, `npx jest`, `sh -c ...`) when a run hangs, or passing a misspelled command name, shell builtin, or shell function. In this repository, running `node --test apps/app/test/channel-reconnect.test.ts` in a timed loop (the motivating eval scenario) spawns a child test-worker process per run, and `pnpm`/`npx` always spawn child processes.

**Evidence** — `.claude/rules/shell.md:7`

```markdown
- **macOS has no `timeout`.** Set the Bash tool's own time limit. For one command among several, use `perl -e 'alarm shift; exec @ARGV' 60 <command>`, which ends it after 60 seconds.
```

**Failure mode** — Two distinct failures proved by execution:

1. `alarm` delivers `SIGALRM` only to the single `exec`'d process, not to its descendants:
   - `out=$(perl -e 'alarm shift; exec @ARGV' 1 pnpm test:scripts 2>&1)` -> `pnpm` died (`rc=142`), while Vitest kept running all 13 test files / 210 tests to completion and held stdout open for **39 seconds** on a 1-second limit.
   - `out=$((cd apps/app && perl -e 'alarm shift; exec @ARGV' 1 npx jest auth-routing) 2>&1)` -> `npx` died (`rc=142`), while Jest ran all 13 tests to completion and blocked for **7 seconds**.
   - `perl -e 'alarm shift; exec @ARGV' 1 node --test <hanging-test>` -> the outer `node` process died at 1s (`rc=142`), leaving its test-worker `node` child running as an orphan under `PPID=1`.
   - `node docs/reviews/t3/shell-rule/repro/perl-timeout.mjs` -> `FAIL: child-process timeout: elapsed=4109ms status=null (expected <2500ms and non-zero)` on `sh -c 'sleep 4; echo done'` with a 1-second limit.
2. Perl's `exec @ARGV` without `or die` returns false without printing an error and lets the script fall off the end with exit status `0`:
   - `perl -e 'alarm shift; exec @ARGV' 2 /nonexistent/bin/foo` -> exit `0`, empty stdout and stderr.
   - `perl -e 'alarm shift; exec @ARGV' 2 cd /tmp` -> exit `0`, empty stdout and stderr.
   - `node docs/reviews/t3/shell-rule/repro/perl-timeout.mjs` -> `FAIL: missing command: status=0 stderr="" (expected non-zero and stderr message)`.

**Recommended fix** — Put the command in its own process group, send `SIGTERM` to that group on `SIGALRM` (exiting `124` like GNU `timeout`), check `exec` with `or die "$!\n"`, and forward the child's exit status:

```diff
- - **macOS has no `timeout`.** Set the Bash tool's own time limit. For one command among several, use `perl -e 'alarm shift; exec @ARGV' 60 <command>`, which ends it after 60 seconds.
+ - **macOS has no `timeout`.** Set the Bash tool's own time limit. For one command among several, use `perl -e 'my $t=shift; my $p=fork//die; if(!$p){setpgrp; exec @ARGV or die "$!\n"} $SIG{ALRM}=sub{kill -15,$p; exit 124}; alarm $t; waitpid $p,0; exit($?&127?128+($?&127):$?>>8)' 60 <command>`, which ends it and its child processes after 60 seconds.
```

**Remediation brief**

- **Design intent:** `.claude/rules/shell.md` gives agents a self-contained, stock-macOS command to time-limit one command inside a larger shell call without requiring GNU `coreutils` or extra repo scripts. Because real commands in this repository (`node --test`, `pnpm`, `npx jest`, `sh -c`) spawn child processes, the timer must terminate the child's whole process group and must exit non-zero with a diagnostic if `exec` fails, while preserving normal exit codes (`0`, non-zero, and `128+sig`) and staying short enough for an agent rule file. Failure mode of the fix itself: a descendant that explicitly traps or ignores `SIGTERM` will survive `kill -15, $p` (same as default GNU `timeout`), and interrupting the outer `perl` process itself does not automatically signal the child's new process group; in both cases the Bash tool's own outer time limit remains the backstop.
- **Full surface:** `.claude/rules/shell.md:7`.
- **Must preserve:**
  - Works in stock macOS zsh using `/usr/bin/perl` with no third-party packages and no nested single quotes inside the `-e '...'` expression.
  - Preserves exit code `0` on success, the child's exact exit code on non-zero exit (e.g., `7`), and `128 + signal` when killed by another signal (e.g., `137` on `SIGKILL`).
  - Exits non-zero (`124`) on timeout and terminates descendants of `sh -c`, `node --test`, `pnpm`, and `npx jest` so captured stdout closes at the limit and no worker is orphaned.
  - Keeps `.claude/rules/shell.md` short and free of em-dashes, and does not repeat `.claude/hooks/session-shell.sh` (`NO_NOMATCH`).
- **Do not touch:** `.claude/rules/shell.md:3` and `.claude/rules/shell.md:6` (verified and cleared under Reviewed and Dismissed).
- **Proof:** `node docs/reviews/t3/shell-rule/repro/perl-timeout.mjs` (fails now with both child-process timeout and missing-command failures; must exit `0` after the fix). Also re-verify zero orphaned `node` children on a timed-out `node --test` run.

### 2. `(cd apps/app && npx jest gif)` matches zero Jest tests and uses `npx` instead of `pnpm` — LOW

- **Location:** `.claude/rules/shell.md:5`
- **Attribution:** introduced by `14daccb` ("Tell agents what the shell does with cd, refs and timeout").
- **Real-world trigger:** Brief criterion 1 requires every command recommended by `.claude/rules/shell.md` to do what it says in the session's zsh. An agent copying or extrapolating from `(cd apps/app && npx jest gif)` gets a silent zero-test exit and uses `npx` instead of `pnpm`.

**Evidence** — `.claude/rules/shell.md:5`

```markdown
- **Work from the root, and put a `cd` in a subshell**: `(cd apps/app && npx jest gif)`. A plain `cd apps/app` moves every later call too, so the next `cd apps/app` fails.
```

**Failure mode** — Running `(cd apps/app && npx jest gif)` from the repository root preserves the outer shell's working directory, but prints `No tests found, exiting with code 0` (`Pattern: gif - 0 matches`). `apps/app/jest.config.js:36` restricts Jest to `<rootDir>/test/router/**/*.test.tsx`, none of which has `gif` in its path (`apps/app/test/gif-search.test.ts` runs under `node --test`, not Jest), and `passWithNoTests: true` turns 0 matches into exit `0`. Using `npx` also departs from the repo's `pnpm` tooling.

**Recommended fix** — Point the example at a real Jest router suite via `pnpm exec`:

```diff
- - **Work from the root, and put a `cd` in a subshell**: `(cd apps/app && npx jest gif)`. A plain `cd apps/app` moves every later call too, so the next `cd apps/app` fails.
+ - **Work from the root, and put a `cd` in a subshell**: `(cd apps/app && pnpm exec jest channel-composer)`. A plain `cd apps/app` moves every later call too, so the next `cd apps/app` fails.
```

**Remediation brief**

- **Design intent:** The first bullet illustrates isolating a `cd` inside a subshell `(cd ... && ...)` so subsequent Bash calls stay at the repository root. Using a real Jest router suite (`channel-composer`, which tests the GIF/composer screen) via `pnpm exec` keeps the example truthful to `apps/app/jest.config.js` and the repository's `pnpm` convention.
- **Full surface:** `.claude/rules/shell.md:5`.
- **Must preserve:** The `(cd apps/app && ...)` subshell form and one-line bullet structure; caller `pwd` must remain at the repo root after running the example.
- **Do not touch:** `.claude/rules/shell.md:3` and `.claude/rules/shell.md:6` (verified and cleared under Reviewed and Dismissed).
- **Proof:** From the repository root in zsh, run `before=$(pwd); (cd apps/app && pnpm exec jest channel-composer) && [ "$(pwd)" = "$before" ]` (must run and pass `test/router/channel-composer.test.tsx`, 28 tests, with unchanged `pwd`; compare against `(cd apps/app && npx jest gif)` printing `No tests found, exiting with code 0`).

## Needs Further Investigation

None.

## Reviewed and Dismissed

- `.claude/rules/shell.md:6` (`git show "${ref}:apps/server/src/worker.ts"` and zsh colon-modifier warning) — dismissed: verified in zsh that `"$ref:apps/server/src/worker.ts"` expands `:a` even inside double quotes (`<cwd>/HEADpps/server/src/worker.ts`, git exits 128), `"$ref:AGENTS.md"` expands `:A`, `"$ref:scripts/foo"` fails with `zsh: bad substitution`, and braced `"${ref}:apps/server/src/worker.ts"` exits 0 against the real file.
- `.claude/rules/shell.md:3` (Mac / Bash tool persistent CWD scope and non-overlap with `.claude/hooks/session-shell.sh` and `.claude/rules/waiting.md`) — dismissed: Claude Code's Bash tool runs zsh on macOS and persists CWD across calls, subshell `(cd ...)` is equally safe in non-persistent shells, `.claude/rules/shell.md` does not repeat `NO_NOMATCH`/globs from `.claude/hooks/session-shell.sh` (on sibling branch `t3/session-shell`), and it complements `.claude/rules/waiting.md` without duplicating it.
- `CLAUDE.md` alongside `AGENTS.md` at repository root — dismissed: `CLAUDE.md` is a single-line `@AGENTS.md` include, not a competing rules file.
- `docs/reviews/t3/shell-rule/brief.md:3,7,17` (references to `pnpm evals:history`, `evals/history/lib/slips.mjs`, and `.claude/hooks/session-shell.sh` absent on `main`) — dismissed: `brief.md` is an issue stand-in for a sibling branch alongside `t3/history-evals-harness` and `t3/session-shell`, not a runtime dependency of `.claude/rules/shell.md`.

## Minor / nits

- `.claude/rules/shell.md:6` says zsh reads `:a`, `:s`, and `:A` as modifiers "so git gets a path that does not exist". For `:a` (`apps/...`) and `:A` (`AGENTS.md`), git receives a mangled path; for `:s` (`scripts/...`), zsh aborts before launching git with `bad substitution`. The rule's instruction ("Brace a variable before a colon") prevents all of them, so no behavioural risk.
- `docs/reviews/t3/shell-rule/brief.md:7` labels the `evals/history/lib/slips.mjs` `cd to nowhere` count (`28 in 20`) as "a second `cd` into a folder the shell is already in", whereas `slips.mjs` matches any `cd: no such file or directory` output (a pattern-match estimate per `evals/history/README.md`).

## Test quality

Branch adds no tests (Phase 4.5 skipped).

## Before opening the PR

- **CI readiness:** `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`, and `pnpm lint` pass cleanly on the branch (and on the preserved repro script).
- **Commit hygiene:** working tree had 0 uncommitted changes at review start on `14daccb` ("Tell agents what the shell does with cd, refs and timeout"); author and committer use a GitHub noreply address. Commit this review doc and `docs/reviews/t3/shell-rule/repro/perl-timeout.mjs` if keeping review artifacts on the branch (`t3/shell-rule pre-PR review 1`).
- **Likely reviewer asks:** Evidence from `pnpm evals:history` (brief acceptance criterion 2) showing slip reduction with no task regression once the updated `perl` one-liner is in place.

## Verdict

**Not ready to open a PR.** Gate: remediate Finding 1 (MEDIUM, `.claude/rules/shell.md:7`) so the recommended `perl` time-limit command terminates child processes (`pnpm`, `jest`, `node --test`, `sh -c`) and fails loudly on `exec` errors, proved by `node docs/reviews/t3/shell-rule/repro/perl-timeout.mjs` passing. Finding 2 (LOW, `.claude/rules/shell.md:5`) can be fixed in the same pass or left as a follow-up, and brief criterion 2 (`pnpm evals:history`) remains to be checked against the eval harness before merging.
