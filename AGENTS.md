# Phon

The rules for this repository are in `.claude/rules/`. Read `.claude/rules/public-repository.md` before any commit,
push or pull request: everything a commit carries is published.

## Branch flow

**Phon runs the per-ticket flow, from phon#53 on (Nick, 2026-12-05).** Each ticket branches from `main` and reaches
`main` through its own pull request, with no epic branch, and the merge owner merges it on its gates. The worktree
rules hold the full flow: `~/.claude/docs/worktrees.md`, "The per-ticket flow (trial)". User-visible work sits behind
the epic's `release_` flag, off, in the registry at `apps/server/src/flags.ts` (README, "Flags").

**An epic in flight keeps the epic-branch flow until it lands.** An epic is in flight when its epic branch exists,
which `git branch -a --list '*phon-<epic number>-*'` shows. Its tickets keep landing on that branch, and the epic
reaches `main` through one pull request. On 2026-12-05 that is phon#1, on `phon-1-church-chat`, whose issue is in the
private archive.

**The merge owner** runs in the main checkout and merges every pull request into `main`, one at a time, by
`docs/merge-rules.md`. The `main` ruleset requires an up-to-date branch, so the check a pull request passes ran on the
tree its merge puts on `main`.

**First per-ticket epic: phon#53**, release readiness. Its tickets carry no release flag: each one keeps `main`
releasable on its own, as the epic's "Release Strategy" says.
