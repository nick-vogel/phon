# Pre-PR review: phon#195 Tell agents to wait for the event, not for a fixed time

**Branch:** `phon-195-waiting` vs `origin/main` (merge-base `e243281`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `a6b4227` (phon#195 wait for the event, not for a fixed time) + 0 files with uncommitted changes, 0 untracked, 1 file total, +18 / -0
**Reviewed against:** `nick-vogel/phon#195` (acceptance criteria), PR #198 body, `AGENTS.md`, `CLAUDE.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, `docs/merge-rules.md`, `README.md`, and the global rules in `~/.claude/rules/` and `~/.claude/docs/review/rules/`
**Date:** 2026-12-29
**Reviewer:** Gemini through Antigravity (Gemini Neon, high) + verify pass, `--fresh`

## What was verified and how

| Check                                                            | Method                                                                                                                                                                                                                                                                              | Result                                                                                                                                                                                         |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Private terms (commits and tree)                                 | `pnpm check:private --range origin/main..HEAD` and `pnpm check:private`                                                                                                                                                                                                             | exit 0                                                                                                                                                                                         |
| Private terms (PR #198 title and body)                           | `gh pr view 198 --repo nick-vogel/phon --json title,body --jq '"\(.title)\n\n\(.body)"' \| pnpm check:private --stdin`                                                                                                                                                              | exit 0                                                                                                                                                                                         |
| Lint                                                             | `pnpm lint` (`biome check .`)                                                                                                                                                                                                                                                       | exit 0, 461 files checked                                                                                                                                                                      |
| Typecheck                                                        | `pnpm typecheck` (`pnpm -r typecheck`)                                                                                                                                                                                                                                              | pass across all 3 packages (`@phon/api-types`, `@phon/app`, `@phon/server`)                                                                                                                    |
| Root script test suite                                           | `pnpm test:scripts`                                                                                                                                                                                                                                                                 | pass: 159 tests across 11 files (including `scripts/dev-server.test.mjs`)                                                                                                                      |
| App and server test suites (local)                               | Not run locally; branch adds only `.claude/rules/waiting.md` and touches no app or server source or tests                                                                                                                                                                           | Not run locally; covered by PR #198 CI below                                                                                                                                                   |
| PR #198 CI checks                                                | `gh pr checks 198 --repo nick-vogel/phon`                                                                                                                                                                                                                                           | all required checks green (`CI/App tests`, `CI/Server tests`, `CI/Lint, type check and scripts`, `CI/Lint, type check and test`, `CI/Look for an open pull request`)                           |
| Command 1: `watch_pull_request`                                  | Checked T3 Code host tool contract and `~/.claude/skills/epic-loop/coordinator.md:634`; checked PR #198 measured median (59.4 s, n=73)                                                                                                                                              | Exists in top-level T3 Code threads; timing statement matches PR #198 data                                                                                                                     |
| Command 2: `gh pr checks <number> --watch --fail-fast`           | `gh pr checks --help`; executed `gh pr checks 198 --watch --fail-fast`, `gh pr checks 180 --watch --fail-fast`, and `gh pr checks --watch --fail-fast` in this worktree, then with `--repo nick-vogel/phon`                                                                         | Flags exist, but command as written exits 1 in this repo (`No default remote repository has been set` due to `origin` + `archive` remotes). With `--repo nick-vogel/phon`, exits 0 (Finding 1) |
| Command 3: `curl -sf localhost:8787/health` loop                 | Verified `apps/server/src/health.ts` (`GET /health`, public, 200 JSON), `wrangler dev` default port `8787` (`wrangler-dist/cli.js:214449`, `.env.example:26`), brace expansion in `zsh`/`bash`/`sh`, and executed against a local HTTP server (two 503s then 200) and a closed port | Works as written: breaks with exit 0 on HTTP 200, prints `{"commit":null}`; exits 0 on timeout as line 12-13 warns                                                                             |
| Command 4: `agent-device` `--settle`, `wait text`, `wait absent` | Checked `agent-device` 0.22.0 (and 0.21.41) `--help`, `help press`, `help fill`, `help scroll`, `help back`, `help wait`, `help workflow`, and `help selectors` under `~/.t3/tools/agent-device/`                                                                                   | All four `--settle` commands, `wait text "<text>"`, and `wait absent <selector>` exist and match the CLI usage; binary is bound via `device_open` rather than on `$PATH`                       |
| Commit metadata and public-repo rules                            | `git log -1 --format=fuller HEAD`, em-dash and home-path grep on `.claude/rules/waiting.md`                                                                                                                                                                                         | GitHub noreply author/committer, zero em-dashes, zero home paths, clean tree                                                                                                                   |
| Phase 4.5 tautology audit                                        | `git diff --name-status e243281`                                                                                                                                                                                                                                                    | Skipped: branch adds or modifies no test files                                                                                                                                                 |

**Overall:** `.claude/rules/waiting.md` is concise, covers all four wait surfaces required by `phon#195`, preserves the carve-out for rate-limit tests, and passes lint, typecheck, script tests, privacy checks, and PR #198 CI. One acceptance criterion fails in this repository as written: `gh pr checks <number> --watch --fail-fast` exits 1 in every worktree of `phon` because the clone has both `origin` and `archive` remotes with no default remote set for `gh`. Adding `--repo nick-vogel/phon` fixes it and matches `README.md:282`. Fix Finding 1 before merging PR #198.

## Approach decisions

- **Pass `--repo nick-vogel/phon` on `gh` commands written in repo docs and rules**, matching `README.md:282` (`gh run list --repo nick-vogel/phon`) and `~/.claude/docs/worktrees.md:178`, because this repository carries both `origin` and `archive` remotes and `gh` refuses repo-scoped commands without a default remote.

## Confirmed Issues

### 1. `gh pr checks <number> --watch --fail-fast` fails as written in this repository (missing `--repo nick-vogel/phon`) — MEDIUM

- **Location:** `.claude/rules/waiting.md:8`
- **Attribution:** introduced. `.claude/rules/waiting.md` is a new file added in `a6b4227` (`phon#195 wait for the event, not for a fixed time`); `git show e243281:.claude/rules/waiting.md` does not exist at the merge-base.
- **Real-world trigger:** An agent running in a session without `watch_pull_request` (for example standalone Claude Code or Antigravity CLI) in Nick's `phon` checkout or any of its T3 worktrees follows `.claude/rules/waiting.md:8` and runs `gh pr checks <number> --watch --fail-fast` in the background. Because all worktrees share `.git/config`, which configures both `origin` (`nick-vogel/phon`) and `archive` (`nick-vogel/phon-archive`) without a `gh-resolved` default, `gh` exits 1 immediately instead of watching CI. This directly fails `phon#195`'s second acceptance criterion ("Each command it names exists and works as written").

**Evidence**

```markdown
- **Checks or reviews on a pull request:** call `watch_pull_request` and end the turn. It wakes the thread about a
  minute after CI ends, and the thread is free until then. Where that tool does not exist, run
  `gh pr checks <number> --watch --fail-fast` in the background.
```

**Failure mode**

Running `gh pr checks 198 --watch --fail-fast` (or `gh pr checks 180 --watch --fail-fast`, or `gh pr checks --watch --fail-fast`) in this worktree fails immediately with exit code 1:

```text
X No default remote repository has been set. To learn more about the default repository, run: gh repo set-default --help

please run `gh repo set-default` to select a default remote repository.
```

Running with `--repo nick-vogel/phon` (`gh pr checks 198 --repo nick-vogel/phon --watch --fail-fast`) exits 0 and prints PR #198's check status.

**Recommended fix**

```diff
--- a/.claude/rules/waiting.md
+++ b/.claude/rules/waiting.md
@@ -5,7 +5,7 @@ too short when the machine is busy, and a loop in a tool call holds the whole th
 - **Checks or reviews on a pull request:** call `watch_pull_request` and end the turn. It wakes the thread about a
   minute after CI ends, and the thread is free until then. Where that tool does not exist, run
-  `gh pr checks <number> --watch --fail-fast` in the background.
+  `gh pr checks <number> --repo nick-vogel/phon --watch --fail-fast` in the background.
 - **Your own long command:** start it in the background, and do other work or end the turn. Its end wakes you. Never
   read its output file in a loop. When nothing else is left to do, run it in the foreground with a time limit.
```

**Remediation brief**

- **Design intent:** `.claude/rules/waiting.md` gives agents concrete, copy-ready wait commands for four recurring waits (PR checks, background commands, local server/app startup, simulator screens). Every command named in the rule must run as written inside `phon` checkouts and worktrees without extra setup.
- **Full surface:** `.claude/rules/waiting.md:8` only. Checked all other `gh` commands in `.claude/`, `AGENTS.md`, `README.md`, and `docs/merge-rules.md` (`README.md:282` already passes `--repo nick-vogel/phon`; `docs/merge-rules.md:13` only names the `--merge` method flag and `~/.claude/docs/worktrees.md:178` owns the full merge command with `--repo`).
- **Must preserve:** `--watch`, `--fail-fast`, the `<number>` placeholder, running in the background, and keeping `watch_pull_request` as the primary path. Also preserve zero em-dashes, zero home paths, and a clean `pnpm check:private` pass.
- **Do not touch:** the other three bullets (`Your own long command`, `A server or an app that starts`, `A simulator or emulator screen`) and the closing carve-out for rate-limit tests, all verified and cleared below.
- **Proof:** In this worktree, `gh pr checks 198 --watch --fail-fast` fails now with exit 1 (`No default remote repository has been set`). After the edit, the command in `.claude/rules/waiting.md:8` with `198` substituted (`gh pr checks 198 --repo nick-vogel/phon --watch --fail-fast`) exits 0 and prints PR #198's checks; `pnpm check:private --range origin/main..HEAD` and `pnpm lint` exit 0.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- Bare `agent-device` is not on `$PATH` (installed under `~/.t3/tools/agent-device/0.22.0/node_modules/.bin/agent-device` and supplied as a bound command by T3 Code's `device_open`): dismissed because T3 Code instructions and Nick's global rules already require calling `device_open` to obtain the bound `agent-device` command, `agent-device --help` uses `agent-device` as its canonical command name, and `.claude/rules/public-repository.md` forbids committing a local home path.
- `agent-device` subcommands and flags (`press`, `fill`, `scroll`, `back` with `--settle`, `wait text "Expected text"`, `wait absent <selector>`): dismissed because all six forms were verified verbatim against `agent-device` `0.22.0` (and `0.21.41`) `help <command>` output.
- `for i in {1..150}; do curl -sf localhost:8787/health && break; sleep 0.2; done` exits 0 when all 150 attempts fail: dismissed because line 12-13 explicitly warns "Then check that it did answer: the loop also ends when the limit passes."
- `localhost:8787/health` endpoint and port: dismissed because `wrangler dev` defaults to port `8787` (`apps/server/node_modules/wrangler/wrangler-dist/cli.js:214449`, `.env.example:26`) and `GET /health` is public, unauthenticated, and returns 200 JSON (`apps/server/src/health.ts:14-18`).
- `watch_pull_request` waking "about a minute after CI ends" and PR #198 measured claims: dismissed because PR #198 scopes its table to Dec 5 to 28, gives `n` for every median (`12 loops`, `73 updates`, `76 commands`, `30 commands`), qualifies the simulator per-press figures as sizes, and states no guaranteed saving, complying with `measured-claims`.
- `gh pr checks` fallback vs T3 Code's "Delegated children never watch" rule: dismissed because line 7 scopes the fallback to environments where `watch_pull_request` does not exist, and T3 Code's own prompt already bars delegated children from watching PRs by any method.
- `.claude/rules/waiting.md` not listed in `AGENTS.md`: dismissed because `AGENTS.md:3` points at `.claude/rules/` as a directory and does not list `.claude/rules/testing.md` either; Claude Code auto-loads `.claude/rules/*.md`.
- `CLAUDE.md` alongside `AGENTS.md` at repo root: dismissed because `CLAUDE.md` is a single-line `@AGENTS.md` include, not a competing rules file.
- Rate-limit tests untouched ("What must stay true?" in `phon#195`): dismissed because `git diff --name-status e243281` modifies no test files and line 18 explicitly keeps `sleep` where time itself is under test.

## Minor / nits

- `.claude/rules/waiting.md:6-8`: the bullet lead-in covers "Checks or reviews on a pull request", while the fallback `gh pr checks ...` only watches CI checks, not reviews. Not a defect because `watch_pull_request` covers both and `gh` has no single-command watch for reviews.
- `.claude/rules/waiting.md:12`: `{1..150}` requires `bash` or `zsh` (or macOS `/bin/sh`, which is `bash`); in strict POSIX `dash` on Linux it would not expand. Agents on macOS run `zsh` or `bash`, so this is not a defect here.
- `.claude/rules/waiting.md:14-16`: noting "the bound `agent-device` command" on first mention would reinforce that `device_open` provides the binary and session flags, though not required.

## Test quality

Branch adds no tests; Phase 4.5 tautology audit skipped. Existing root script tests (`pnpm test:scripts`: 159 tests across 11 files) pass locally and all PR #198 CI suites (`App tests`, `Server tests`, `Lint, type check and scripts`) are green.

## Before opening the PR

- **CI readiness:** `pnpm check:private --range origin/main..HEAD`, `pnpm check:private`, `pnpm check:private --stdin` (PR #198), `pnpm lint`, `pnpm typecheck`, `pnpm test:scripts`, and all PR #198 CI checks are green.
- **Commit hygiene:** working tree was clean on `a6b4227` (`phon#195 wait for the event, not for a fixed time`), with GitHub noreply author and committer. Only this review doc is untracked.
- **Likely reviewer asks:** confirming that every command in `.claude/rules/waiting.md` runs as written in this repo (blocked by Finding 1 until `--repo nick-vogel/phon` is added).

## Verdict

**Not ready to merge as-is.** One confirmed MEDIUM finding gates PR #198:

- **Must fix before merge:** Finding 1 (add `--repo nick-vogel/phon` to the `gh pr checks` command at `.claude/rules/waiting.md:8` so it runs without failing on this repo's two remotes).

## Remediation: 2026-12-29

| Finding    | Commit                                                                                                     | Proof                                                                                                                                                                                                                         | Comments added | Verify verdict |
| ---------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- | -------------- |
| 1 (MEDIUM) | `82aa6c2` phon#195 pre-PR review 1 finding 1: the fallback for a pull request's checks named no repository | red to green: `gh pr checks 198 --repo nick-vogel/phon --watch --fail-fast` exits 0. Without the repository it also passed when I ran it, so I did not see the failure myself. It depends on a default the clone may not have | 0              | fixed          |
