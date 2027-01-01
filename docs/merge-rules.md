# Merge rules

The merge owner (`/km:merge-owner`) reads this file before its first gate. Read from GitHub on
2026-12-02, after the repository went public, and again on 2026-12-05, after strict mode went on
(phon#44).

- **Review rules.** A ruleset on `main` requires a pull request, with no approval required and no
  bypass. A push to a PR dismisses a stale review, but no review is required, so a push costs
  nothing. Every review thread must be resolved before the merge. The ruleset requires an
  up-to-date branch (`strict_required_status_checks_policy: true`): a PR merges only when its head
  contains the current `main`. It also blocks a force push and a deletion of `main`, so every
  change to `main`, this file included, lands through a PR.
- **Merge method.** A merge commit (`gh pr merge <n> --merge`) for every pull request, an epic's
  and a ticket's alike. The ruleset allows no other method.
- **Together check.** CI runs six parallel jobs on every pull request: `tooling` (`pnpm lint`,
  `pnpm typecheck`, and `test:unit` of `@phon/app` and `@phon/server`), `test-scripts`
  (`pnpm test:scripts`), two of `test-app` (`pnpm --filter @phon/app test:router`, a shard each), and
  two of `test-server` (`pnpm --filter @phon/server test:worker`, a shard each), each starting with
  `pnpm install --frozen-lockfile` (the app and server test jobs install their own package only), gated
  by the required `"Lint, type check and test"` check.
  When `main` moved under a PR, GitHub blocks the merge until the branch is updated, and CI then
  tests the combined tree.
- **Repo gates.**
  - `pnpm check:private --range origin/main..origin/<head>` passes on the PR's commits, and
    `pnpm check:private --stdin` passes on the PR's title and body. The repository is public, so
    a private term that lands stays in its history (see `.claude/rules/public-repository.md`).
  - Durable Object migrations in `apps/server/wrangler.jsonc` (`migrations`, tags `v1`, `v2`, and
    so on) stay in order across PRs: two PRs that each add the next tag conflict, and the second
    one takes the tag after the first. Once released, a migration blocks every rollback to a
    version from before it: the README's "Rolling back" says how to release one so a later bad
    release can still roll back, and what to do when a bad release carried one.
- **Post-merge run.** One, and only after a merge that changes `pnpm-lock.yaml`,
  `apps/app/jest.config.js` or its own file: `warm-jest-cache.yml` saves the Jest cache that new pull
  requests start from. It gates nothing: when it fails, new pull requests run slower, and rerunning
  it fixes that. CI itself skips a push to `main`, and that is safe because strict mode makes
  every merged tree a tested one: the PR's head already contains `main`, so the merge commit holds
  the same tree the PR's required check passed. Keep strict mode on while the push run stays off:
  without it, a merge can put a tree on `main` that no check ran on. A merge deploys nothing: a
  deploy is a published release (the README's "Deploying").
