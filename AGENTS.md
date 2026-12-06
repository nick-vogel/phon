# Phon

The rules for this repository are in `.claude/rules/`. Read `.claude/rules/public-repository.md` before any commit,
push or pull request: everything a commit carries is published.

## Branch flow

**Phon runs the per-ticket flow for phon#53 and every epic that starts after it (Nick, 2026-12-05).** Each ticket
branches from `main` and reaches `main` through its own pull request, with no epic branch, and the merge owner merges
it on its gates. The worktree rules hold the full flow: `~/.claude/docs/worktrees.md`, "The per-ticket flow (trial)".
User-visible work sits behind the epic's `release_` flag, off, in the registry at `apps/server/src/flags.ts` (README,
"Flags"). The registry holds only `ops` flags so far: the first epic that needs a release flag adds the `release`
kind.

**An epic in flight keeps the epic-branch flow until it lands.** An epic is in flight when its epic branch is on
`origin`, which `git ls-remote --heads origin 'phon-<epic number>-*'` shows. Its tickets keep landing on that branch,
and the epic reaches `main` through one pull request. On 2026-12-05 `origin` holds no epic branch, only `main` and a
ticket's own branch, so no epic is in flight.
A branch from the private archive is not an epic branch here: it shares no history with `main`.

**The merge owner** runs in the main checkout and merges every pull request into `main`, one at a time, by
`docs/merge-rules.md`.

**First per-ticket epic: phon#53**, release readiness. Its tickets carry no release flag: each one keeps `main`
releasable on its own, as the epic's "Release Strategy" says.
