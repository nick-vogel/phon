# Pre-PR review: phon#193 Scratch trees with linked workspace folders (adversarial)

**Branch:** `phon-193-scratch-tree` vs `origin/main` (merge-base `cdfe49ed14c81f0eb1e21a3f79d0ba4d9b60814a`, Merge pull request #196 from nick-vogel/phon-192-shared-packages-cache)  
**Reviewed at:** HEAD `b5dbea73abd6b3f23e1e8c5ae247c32ac1ab5e0c` (phon#193 pre-PR review 5 remediation, closed), 0 uncommitted files, 0 untracked files  
**Re-checking:** `docs/reviews/phon-193/pre-pr-review-5.md` (added at `d31a970fa554220511deccd94520ce3429d4823e`, phon#193 pre-PR review 5)  
**Scope (fix commits):** 2 commits, 2 files changed (`scripts/lib/scratch-tree.mjs`, `scripts/lib/scratch-tree.test.mjs`), +43 / -22:

- `71b739f7959db6ce69bc0c37f1c054ca6fe7813d` (phon#193 pre-PR review 5 finding 1: two names for one folder of packages stopped the script)
- `4864505e6b3ca5ac5770f0ba3077be68e94b1053` (phon#193 pre-PR review 5 finding 1: test an empty folder of packages that leads out)

**Reviewed against:** `docs/reviews/phon-193/pre-pr-review-5.md`, [phon#193](https://github.com/nick-vogel/phon/issues/193), `AGENTS.md`, `.claude/rules/testing.md` (rule 7), `.claude/rules/public-repository.md`  
**Date:** 2026-12-29  
**Reviewer:** Gemini 4 Neon (high), adversarial pass (re-check)

**Scope note:** The closure table in `docs/reviews/phon-193/pre-pr-review-5.md` names `71b739f` only. `git log --reverse --format='%H %s' d31a970..HEAD --grep "pre-PR review 5 finding"` also returns `4864505` (which adds a test for an empty external workspace group link). Per the re-check procedure, both commits are included in the scope below.

## Prior-review closure

- **Finding 1 (MEDIUM, two workspace groups pointing to the same directory stop tree creation):** Closed. Both modes of `node docs/reviews/phon-193/repro/workspace-aliases.mjs shared` and the `group` control pass on HEAD, and the regression test in `scripts/lib/scratch-tree.test.mjs` passes.
- **Finding 2 (LOW, an individually linked package can lose its only dependency):** Closed for its stated current-checkout trigger. Both modes of `node docs/reviews/phon-193/repro/workspace-aliases.mjs individual` pass on HEAD, the regression test passes, a workspace symlink to a deeper folder (`../a/b/tool`) resolves `workspace:*` imports from the scratch tree, and a package symlink to the workspace root (`..`) is deduplicated without error.
- **Regressions from `71b739f`:** Three regressions were proved by differential execution against the parent commit `d5ab1d7b25d5a3c907463a90d3ada5ca725a37d2` (`71b739f^`). All three require workspace symlinks that do not exist in Phon (which tracks zero symlinks at HEAD and has never tracked symlinks under `apps/` or `packages/`), and all three are rated LOW.

## What was verified and how

| Check                                                                                      | Method                                                                                                                                              | Result                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Checkout, source and scope                                                                 | Verified `origin`, `review-source`, `DOC_AT`, fix commits, merge base, SHAs and clean starting tree                                                 | Correct repository and ticket; closure table omitted `4864505`, included in scope                                                                                                                                            |
| Script test suite                                                                          | Ran `pnpm test:scripts` on HEAD                                                                                                                     | All 13 test files (210 tests, including all 28 in `scripts/lib/scratch-tree.test.mjs`) passed                                                                                                                                |
| Finding 1 closure (`shared` + `group` control)                                             | Ran `node docs/reviews/phon-193/repro/workspace-aliases.mjs shared` and `group` on HEAD                                                             | Held. Both modes (`install: true` and `false`) exited 0 and printed 42                                                                                                                                                       |
| Finding 2 closure (`individual`)                                                           | Ran `node docs/reviews/phon-193/repro/workspace-aliases.mjs individual` on HEAD                                                                     | Held. Both modes exited 0 and printed 42                                                                                                                                                                                     |
| Individual package link to workspace root and deeper `workspace:*` consumer                | Differential run on `71b739f^` vs HEAD with `packages/root -> ..` and `packages/tool -> ../a/b/tool` depending on `workspace:*`                     | Held. Root alias deduplicated cleanly; deeper linked package resolved modified tree copy on HEAD (failed on parent)                                                                                                          |
| Empty external group link (`4864505`)                                                      | Differential run on `71b739f^` vs HEAD with `packages -> .git/empty`                                                                                | Held. Both revisions threw `ScratchTreeError`                                                                                                                                                                                |
| `--at` commit with `packages -> libs` while checkout has real `packages/`                  | Differential run on `71b739f^` vs HEAD, preserved in `repro/recheck-5-regressions.mjs at-linked-group`                                              | Broke on HEAD only (regression 1, LOW). Parent printed 42; HEAD omitted `node_modules` and threw `MODULE_NOT_FOUND`                                                                                                          |
| Case-differing package alias on case-insensitive disk (`packages/alias -> ../Apps/server`) | Differential run on `71b739f^` vs HEAD, preserved in `repro/recheck-5-regressions.mjs case-alias`                                                   | Broke on HEAD only (regression 2, LOW). Parent succeeded; HEAD failed with `EEXIST`                                                                                                                                          |
| Package symlink into root `node_modules` (`packages/ext -> ../node_modules/<dep>`)         | Differential run on `71b739f^` vs HEAD plus pnpm install/add isolation check, preserved in `repro/recheck-5-regressions.mjs root-node-modules-link` | Broke refusal on HEAD only (regression 3, LOW). Parent threw `ScratchTreeError`; HEAD created tree with `packages/ext` resolving into `root/node_modules/.pnpm/...`, though pnpm install and add did not mutate the checkout |
| Privacy check                                                                              | Ran `pnpm check:private` on HEAD after writing review artifacts                                                                                     | Passed                                                                                                                                                                                                                       |

**Overall:** Both findings from `docs/reviews/phon-193/pre-pr-review-5.md` are closed against their preserved repros and regression tests, and all 210 script tests pass. Commit `71b739f` introduced three LOW regressions in symlink layouts that do not occur in Phon (zero tracked symlinks in the repository). There are zero CRITICAL, HIGH or MEDIUM blockers.

## Confirmed Issues

### 1. `--at` a commit whose package group is a symlink silently omits borrowed `node_modules` when the checkout has a real folder — LOW

- **Location:** `scripts/lib/scratch-tree.mjs:68-86,119-137,162-172`
- **Attribution:** Introduced by `71b739f7959db6ce69bc0c37f1c054ca6fe7813d` (phon#193 pre-PR review 5 finding 1: two names for one folder of packages stopped the script). On parent `d5ab1d7b25d5a3c907463a90d3ada5ca725a37d2` (`71b739f^`), `workspaceFolders(tree)` returned workspace paths (`packages/tool`), so `borrowPackages` looked up `join(root, 'packages/tool', 'node_modules')` and succeeded. Commit `71b739f` switched `workspaceFolders(tree)` to return resolved paths in `tree` (`libs/tool`) without retaining the workspace path for lookup in `root`.
- **Real-world trigger:** Checking out an older commit with `--at <ref>` where `packages` was a symlink to `libs` while the current checkout has a real `packages/` folder and an identical `pnpm-lock.yaml`. Capped at LOW: Phon tracks zero symlinks at HEAD and has never tracked symlinks under `apps/` or `packages/`, the failure surfaces loudly as `MODULE_NOT_FOUND` rather than silent wrong output, and `--install` works around it. Upgrade to MEDIUM if Phon adopts symlinked workspace groups across commits.

**Evidence**

```js
for (const name of readdirSync(join(tree, group))) {
  const path = join(group, name)
  if (leadsToFolder(join(tree, path))) found.add(pathInTree(path))
}
```

```js
for (const folder of folders) {
  const own = join(folder, 'node_modules')
  if (existsSync(join(root, own))) linkPackages(root, join(root, own), join(tree, own))
}
```

**Failure mode**

Commit 1 has `packages -> libs` with `libs/tool` depending on `vendor/lib`. Commit 2 replaces the symlink with a real `packages/tool` directory; `pnpm-lock.yaml` is unchanged because pnpm records importers under `packages/tool`. Running `makeScratchTree(root, { at: linkedSha })` passes lockfile comparison, resolves `workspaceFolders(tree)` to `Set(['', 'libs/tool'])`, checks `existsSync(join(root, 'libs/tool', 'node_modules'))` (false), and returns a scratch tree with no `packages/tool/node_modules`. Running `node packages/tool/index.cjs` then fails with `Error: Cannot find module 'lib'`. On `71b739f^`, the same fixture prints `42`.

**Recommended fix**

Return a `Map` from `workspaceFolders(tree)` keyed by each unique destination path in `tree`, storing its candidate source paths (starting with `'' -> ['']`, and appending each workspace `path` to `found.get(dest)`). Clean each unique destination once in `makeScratchTree`, and in `borrowPackages` pick the first candidate in `[dest, ...sources]` whose `node_modules` exists in `root`:

```js
function workspaceFolders(tree) {
  const found = new Map([['', ['']]])
  const pathInTree = (path) => {
    const real = relative(tree, realpathSync.native(join(tree, path)))
    if (real.split(sep)[0] !== '..') return real
    throw new ScratchTreeError(
      `${path} is a link that leads out of the scratch tree, and pnpm would install packages there.`,
    )
  }
  for (const group of ['apps', 'packages']) {
    if (!leadsToFolder(join(tree, group))) continue
    pathInTree(group)
    for (const name of readdirSync(join(tree, group))) {
      const path = join(group, name)
      if (!leadsToFolder(join(tree, path))) continue
      const dest = pathInTree(path)
      const sources = found.get(dest) ?? []
      sources.push(path)
      found.set(dest, sources)
    }
  }
  return found
}
```

```js
for (const [dest, sources] of folders) {
  const source = [dest, ...sources].find((path) => existsSync(join(root, path, 'node_modules')))
  if (source !== undefined) {
    linkPackages(root, join(root, source, 'node_modules'), join(tree, dest, 'node_modules'))
  }
}
```

**Remediation brief**

- **Design intent:** Each physical package directory in `tree` must be cleaned and populated with `node_modules` at most once, even when multiple workspace paths alias it. When borrowing from `root`, the physical path in `tree` may differ from the physical path in `root` under `--at`, so borrowing falls back to the workspace path(s) that matched `pnpm-lock.yaml`.
- **Full surface:** Update `workspaceFolders` at `scripts/lib/scratch-tree.mjs:68-86`, cleanup iteration at `scripts/lib/scratch-tree.mjs:162-165` (iterate `folders.keys()`), and `borrowPackages` at `scripts/lib/scratch-tree.mjs:132-135`. Add a regression test next to `scripts/lib/scratch-tree.test.mjs:167-179`.
- **Must preserve:** Keep `dest` tried before workspace aliases so current-checkout linked packages (`individual` and `shared` layouts) keep their exact source directory and relative depth. Keep `rmSync` cleaning each physical destination once before `--install` and borrowing, keep external group/package refusal and empty external group refusal, and keep `pnpm test:scripts` plus all three modes of `docs/reviews/phon-193/repro/workspace-aliases.mjs` green.
- **Do not touch:** Lockfile comparison at `scripts/lib/scratch-tree.mjs:120-131` and `carryUncommitted` at `scripts/lib/scratch-tree.mjs:42-61`.
- **Proof:** Run `node docs/reviews/phon-193/repro/recheck-5-regressions.mjs at-linked-group` from the repository root. HEAD exits 1 with `MODULE_NOT_FOUND`; fixed code must exit 0.

### 2. A package symlink whose capitalization differs from the target folder stops tree creation with `EEXIST` on case-insensitive disks — LOW

- **Location:** `scripts/lib/scratch-tree.mjs:68-86,145`
- **Attribution:** Introduced by `71b739f7959db6ce69bc0c37f1c054ca6fe7813d` (phon#193 pre-PR review 5 finding 1: two names for one folder of packages stopped the script). On parent `d5ab1d7b25d5a3c907463a90d3ada5ca725a37d2` (`71b739f^`), `isFolder` excluded single-package symlinks such as `packages/alias -> ../Apps/server`, so only `apps/server` was borrowed and tree creation succeeded. Commit `71b739f` switched to `leadsToFolder` and deduplicates with Node's JS `realpathSync`, which does not canonicalize filesystem case on macOS APFS.
- **Real-world trigger:** A macOS (case-insensitive APFS) checkout containing a workspace package symlink whose target differs in capitalization from the real folder (`packages/alias -> ../Apps/server` beside `apps/server`). Capped at LOW: Phon tracks zero symlinks, fails loudly with `EEXIST`, and removes the temporary tree in the `catch` handler.

**Evidence**

```js
  const pathInTree = (path) => {
    const real = relative(tree, realpathSync(join(tree, path)))
    if (real.split(sep)[0] !== '..') return real
```

```js
export function makeScratchTree(root, { at, install = false } = {}) {
  const tree = realpathSync(mkdtempSync(join(tmpdir(), 'phon-scratch-')))
```

**Failure mode**

On macOS APFS with `apps/server` and `packages/alias -> ../Apps/server`, `realpathSync(join(tree, 'apps/server'))` ends in `apps/server` while `realpathSync(join(tree, 'packages/alias'))` ends in `Apps/server`. Both strings enter `found`. `borrowPackages` calls `mkdirSync` for `apps/server/node_modules`, then calls `mkdirSync` for `Apps/server/node_modules` (the same directory on disk), throwing `EEXIST` and aborting scratch-tree creation. On `71b739f^`, creation succeeded.

**Recommended fix**

Use `realpathSync.native` for both `tree` and `pathInTree` so resolved paths carry the filesystem's canonical casing on case-insensitive disks (verified on macOS APFS: `realpathSync.native` returns `.../apps/server` for `packages/alias -> ../Apps/server`):

```js
const real = relative(tree, realpathSync.native(join(tree, path)))
```

```js
const tree = realpathSync.native(mkdtempSync(join(tmpdir(), 'phon-scratch-')))
```

**Remediation brief**

- **Design intent:** Deduplicating aliased workspace folders by path in `tree` requires canonical filesystem casing on case-insensitive disks so two paths to the same inode produce the same key.
- **Full surface:** Update `scripts/lib/scratch-tree.mjs:71` (`pathInTree`) and `scripts/lib/scratch-tree.mjs:145` (`tree` creation, so `relative(tree, ...)` compares two paths produced by `realpathSync.native`). Add a case-differing alias test in `scripts/lib/scratch-tree.test.mjs` next to lines 167-179.
- **Must preserve:** Keep `ScratchTreeError` for external targets, keep strict `mkdirSync(to)` in `linkPackages` at `scripts/lib/scratch-tree.mjs:96`, and keep `pnpm test:scripts` green on both case-insensitive macOS and case-sensitive Linux.
- **Do not touch:** `carryUncommitted` case-change handling at `scripts/lib/scratch-tree.mjs:42-61` (covered by existing test at `scripts/lib/scratch-tree.test.mjs:195-208`).
- **Proof:** Run `node docs/reviews/phon-193/repro/recheck-5-regressions.mjs case-alias` from the repository root on a case-insensitive filesystem. HEAD exits 1 with `EEXIST`; fixed code must exit 0.

### 3. A workspace package symlink pointing through the root `node_modules` is no longer refused in default mode — LOW

- **Location:** `scripts/lib/scratch-tree.mjs:119-137,162-172`
- **Attribution:** Introduced by `71b739f7959db6ce69bc0c37f1c054ca6fe7813d` (phon#193 pre-PR review 5 finding 1: two names for one folder of packages stopped the script). On parent `d5ab1d7b25d5a3c907463a90d3ada5ca725a37d2` (`71b739f^`), `borrowPackages` called `workspaceFolders(tree)` a second time after populating `tree/node_modules` with symlinks into `root/node_modules/.pnpm/...`, which caught `packages/ext -> ../node_modules/<dep>` and threw `ScratchTreeError`. Commit `71b739f` passes the pre-borrow `folders` into `borrowPackages` and never re-validates after `tree/node_modules` is populated.
- **Real-world trigger:** A checkout with a workspace symlink `packages/ext -> ../node_modules/<dep>` targeting an installed dependency in root `node_modules`. Rated LOW: no writer in Phon or pnpm produces a workspace package symlink into `../node_modules/`, Phon tracks zero symlinks, and executed `pnpm install --offline --no-frozen-lockfile` and `pnpm add` commands in the resulting scratch tree did not mutate the target package inside `root/node_modules/.pnpm/`.

**Evidence**

```js
    const folders = workspaceFolders(tree)
    for (const folder of folders) {
      rmSync(join(tree, folder, 'node_modules'), { recursive: true, force: true })
    }
    if (install) {
      ...
    } else borrowPackages(root, tree, folders)
```

```js
for (const folder of folders) {
  const own = join(folder, 'node_modules')
  if (existsSync(join(root, own))) linkPackages(root, join(root, own), join(tree, own))
}
copyFileSync(installed, join(tree, BORROWED_LOCK))
```

**Failure mode**

Before `borrowPackages`, `tree/node_modules` does not exist, so `packages/ext -> ../node_modules/dep` is dangling and skipped by `leadsToFolder`. `borrowPackages` then creates `tree/node_modules/dep` pointing to `root/node_modules/.pnpm/dep@.../node_modules/dep`. Because `workspaceFolders(tree)` is not called again, `makeScratchTree(root)` succeeds with `tree/packages/ext` resolving outside `tree` into `root/node_modules/.pnpm/`. On `71b739f^`, `makeScratchTree(root)` threw `ScratchTreeError` and removed the scratch tree.

**Recommended fix**

Re-run `workspaceFolders(tree)` after borrowing packages in `borrowPackages` so any workspace symlink that resolved through the newly linked `node_modules` to a path outside `tree` raises `ScratchTreeError` and is cleaned up by `makeScratchTree`'s `catch`:

```js
for (const folder of folders) {
  const own = join(folder, 'node_modules')
  if (existsSync(join(root, own))) linkPackages(root, join(root, own), join(tree, own))
}
copyFileSync(installed, join(tree, BORROWED_LOCK))
workspaceFolders(tree)
```

**Remediation brief**

- **Design intent:** No workspace group or package entry in a returned scratch tree may resolve outside `tree`, including via symlinks created by `borrowPackages` inside `tree/node_modules`.
- **Full surface:** Call `workspaceFolders(tree)` at the end of `borrowPackages` (`scripts/lib/scratch-tree.mjs:136`). Cleanup on error is already handled by `makeScratchTree`'s `try/catch` at `scripts/lib/scratch-tree.mjs:174-177`. Add a regression test in `scripts/lib/scratch-tree.test.mjs` next to lines 142-166.
- **Must preserve:** Keep `folders` computed before `rmSync` at line 162 so committed `node_modules` symlinks are removed before borrowing and `--install`, and keep `borrowPackages` iterating the deduplicated `folders` once so `mkdirSync` is not repeated. Keep `pnpm test:scripts` green.
- **Do not touch:** `linkPackages` at `scripts/lib/scratch-tree.mjs:95-112` and `--install` mode at `scripts/lib/scratch-tree.mjs:166-171`.
- **Proof:** Run `node docs/reviews/phon-193/repro/recheck-5-regressions.mjs root-node-modules-link` from the repository root. HEAD exits 1 (`Missing expected exception (ScratchTreeError)`); fixed code must exit 0.

## Reviewed and Dismissed

- held: `pnpm test:scripts` passed all 13 test files (210 tests, including all 28 in `scripts/lib/scratch-tree.test.mjs`) on HEAD.
- held: Finding 1 preserved repro `node docs/reviews/phon-193/repro/workspace-aliases.mjs shared` and control `group` exited 0 in both modes on HEAD.
- held: Finding 2 preserved repro `node docs/reviews/phon-193/repro/workspace-aliases.mjs individual` exited 0 in both modes on HEAD.
- held: `packages/root -> ..` (workspace symlink to the repository root) deduplicated cleanly against `''` in `workspaceFolders` on HEAD.
- held: `packages/tool -> ../a/b/tool` (deeper individually linked package depending on `workspace:*`) resolved the scratch tree's modified workspace package on HEAD.
- held: Empty external workspace group link (`packages -> .git/empty`, tested by `4864505`) threw `ScratchTreeError` on both `71b739f^` and HEAD.
- held: `pnpm check:private` passed with no findings.

## Verdict

Zero CRITICAL, zero HIGH, and zero MEDIUM merge blockers; three LOW follow-up regressions (1, 2, 3). Both findings from `docs/reviews/phon-193/pre-pr-review-5.md` (Finding 1 MEDIUM, Finding 2 LOW) are closed.
