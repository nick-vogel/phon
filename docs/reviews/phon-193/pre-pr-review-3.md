# Pre-PR review: phon#193 scratch tree (adversarial)

**Branch:** `phon-193-scratch-tree` vs `origin/main` (merge-base `cdfe49ed14c81f0eb1e21a3f79d0ba4d9b60814a`, `Merge pull request #196 from nick-vogel/phon-192-shared-packages-cache`)
**Reviewed at:** HEAD `363a649d4b789ea8635f6e39bfea94e42aa449f1` (`phon#193 pre-PR review 2`), clean working tree, 10 files total, +1265 / -0
**Reviewed against:** [phon#193](https://github.com/nick-vogel/phon/issues/193), `AGENTS.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`, `README.md`
**Date:** 2026-12-29
**Reviewer:** Gemini Neon (high), adversarial pass

## What was verified and how

| Check                                                                                                                                  | Method                                                                                                                                                                                                                                                                                                      | Result                                                                                                                                                                                                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Checkout and baseline                                                                                                                  | `review-source`, `git merge-base origin/main HEAD`, `git status --porcelain`, `git diff --name-status`                                                                                                                                                                                                      | Clean tree at `363a649`. 5 code/doc files (`.claude/rules/testing.md`, `README.md`, `scripts/scratch-tree.mjs`, `scripts/lib/scratch-tree.mjs`, `scripts/lib/scratch-tree.test.mjs`) plus prior review docs and repros.                                         |
| Script test suite                                                                                                                      | `pnpm test:scripts`                                                                                                                                                                                                                                                                                         | Passed (13 files, 198 tests).                                                                                                                                                                                                                                   |
| A1. `--install` with symlinked `node_modules` / `apps/*/node_modules`                                                                  | `node docs/reviews/phon-193/repro/install-through-linked-node-modules.mjs`                                                                                                                                                                                                                                  | **Broke.** Under `CI=true`, `pnpm install` wiped the target directory behind `root/node_modules`; with `CI` unset, `tree/node_modules` stayed a symlink to the other checkout's wrong packages, and `apps/server/node_modules` was mutated through its symlink. |
| A2. `pnpm rebuild` on a borrowed package with a lifecycle script                                                                       | Real workspace with `esbuild@0.28.2` whose `postinstall` wrote a marker file to `cwd`; ran `pnpm rebuild` and `pnpm rebuild esbuild` in scratch trees                                                                                                                                                       | **Held.** Exited 0; zero changes in `root/node_modules` or `root/apps/server/node_modules`.                                                                                                                                                                     |
| A3. Real-package `pnpm` mutating commands in a scratch tree                                                                            | Real workspace with `esbuild@0.28.2`, `typescript@7.0.2`, `@types/node@26.6.6`, and `@atk2/shared`; ran `install --offline`, `install --force --offline`, `install --shamefully-hoist --offline`, `remove`, `prune`, `up --offline` at root and `apps/server` (plus `--node-linker=hoisted` baseline check) | **Held.** Every command except the explicitly documented `--node-linker=hoisted` left `root/node_modules` and `root/apps/server/node_modules` byte-identical.                                                                                                   |
| A4. Real Phon checks and builds in a live scratch tree                                                                                 | Created a live scratch tree with `node scripts/scratch-tree.mjs` and ran `pnpm lint`, `pnpm typecheck`, `pnpm check:private`, `pnpm check:private --range origin/main..HEAD`, `pnpm --filter @phon/server build`, `pnpm --filter @phon/app build`                                                           | **Held.** All 6 commands passed (including `wrangler deploy --dry-run` and `expo export` for iOS and Android).                                                                                                                                                  |
| A5. `carryUncommitted` with `git rm --cached`, staged-then-deleted, and `git add -N`                                                   | Committed `.env`, ran `git rm --cached .env` (keeping `.env` ignored on disk), staged then deleted a file, and ran `git add -N` on a new file                                                                                                                                                               | **Held.** `.env` and the staged-deleted file were omitted from the tree; the intent-to-add file was copied.                                                                                                                                                     |
| A6. `carryUncommitted` edge inputs (dir-to-file, Unicode, quotes, leading dash, nested `.gitignore`, case-changed symlink replacement) | Created a repo covering all 6 shapes on macOS APFS and inspected the scratch tree and outside symlink targets                                                                                                                                                                                               | **Held.** Every file and nested ignore rule carried accurately; nothing behind the replaced nested symlink was touched.                                                                                                                                         |
| A7. `makeScratchTree` git and `--at` edge cases                                                                                        | Tested repo with no `refs/remotes/origin/*`, `--at HEAD` dropping uncommitted work, `--at` with `--all`/`-n`/`""`, `--at` commit without `pnpm-lock.yaml`, and lockfile precedence when both `.pnpm/lock.yaml` and `.borrowed-lock.yaml` exist                                                              | **Held.** All handled cleanly; invalid refs and missing/mismatched lockfiles threw and cleaned up the temp directory.                                                                                                                                           |
| A8. `linkPackages` with shared `apps/*/node_modules` symlinked to another checkout                                                     | `node docs/reviews/phon-193/repro/shared-app-workspace-link.mjs`                                                                                                                                                                                                                                            | **Broke.** `tree/apps/server/node_modules/@phon/api-types` became an absolute symlink to the other checkout's `packages/api-types` instead of a relative link to `tree/packages/api-types`.                                                                     |
| A9. CLI contract with hook `GIT_DIR` env and bad arguments                                                                             | Ran `scripts/scratch-tree.mjs` from `/tmp` with nonexistent `GIT_DIR`/`GIT_WORK_TREE`, unknown flag, extra positional arg, and bad `--at`                                                                                                                                                                   | **Held.** Ignored `GIT_DIR`/`GIT_WORK_TREE`, exited 2 on invalid args, and left no temp folders behind on failure.                                                                                                                                              |
| A10. Concurrency (4 parallel runs)                                                                                                     | Launched 4 concurrent `node scripts/scratch-tree.mjs` processes against the live Phon checkout                                                                                                                                                                                                              | **Held.** All 4 exited 0 with 4 distinct scratch tree paths.                                                                                                                                                                                                    |
| A11. Workspace package isolation in a live Phon scratch tree                                                                           | Appended a type error to `tree/packages/api-types/src/index.ts` and ran `pnpm --filter @phon/server typecheck`                                                                                                                                                                                              | **Held.** Server typecheck failed on `../../packages/api-types/src/index.ts` inside the scratch tree; checkout remained clean.                                                                                                                                  |
| A12. `pnpm add --offline` in a real-package scratch tree                                                                               | Ran `pnpm add --offline -D typescript@7.0.2` in `apps/server` of a scratch tree with real installed packages                                                                                                                                                                                                | **Held.** Exited 0; zero changes in `root/node_modules` or `root/apps/server/node_modules`.                                                                                                                                                                     |
| A13. `.bin` shim `exec` paths referencing missing `node_modules/.pnpm`                                                                 | Inspected every `exec` line across `node_modules/.bin` and `apps/*/node_modules/.bin`                                                                                                                                                                                                                       | **Cleared.** Every shim invokes `$basedir/../<pkg>/...`, which resolves through the per-package symlinks in `tree`.                                                                                                                                             |
| A14. `--install` inheriting `GIT_DIR` / `GIT_WORK_TREE` in hook environments                                                           | Inspected `scripts/lib/scratch-tree.mjs:139` and `package.json` / workspace `package.json` scripts                                                                                                                                                                                                          | **Cleared.** Phon has no git-invoking install or prepare scripts, and `pnpm install --frozen-lockfile --prefer-offline` does not invoke `git` on Phon's lockfile.                                                                                               |

**Overall:** The core scratch-tree flow holds across real Phon builds, checks, concurrency, and safe `pnpm` commands in normal checkouts. Two breaks were proved when a checkout borrows another checkout's packages through `node_modules` symlinks (a layout `scripts/lib/scratch-tree.test.mjs:206` explicitly supports): `--install` leaves those symlinks in place so `pnpm install` wipes or mutates the target checkout (or silently leaves `tree/node_modules` linked to it), and `linkPackages` points workspace packages under a linked `apps/*/node_modules` back to the other checkout instead of the scratch tree. Both are MEDIUM merge blockers and straightforward to fix in `scripts/lib/scratch-tree.mjs`.

## Confirmed Issues

### 1. `--install` leaves carried-over `node_modules` symlinks in place, mutating the target checkout or leaving `tree/node_modules` linked to it — MEDIUM

- **Location:** `scripts/lib/scratch-tree.mjs:137-145`
- **Attribution:** Introduced on this branch. `git show cdfe49ed14c81f0eb1e21a3f79d0ba4d9b60814a:scripts/lib/scratch-tree.mjs` fails (new file), and `git log --oneline --reverse -S 'frozen-lockfile' cdfe49e..HEAD` traces lines 138-144 to `86687e6` (`phon#193 make a scratch tree in half a second instead of copying the checkout`).
- **Real-world trigger:** A developer or agent working in a checkout whose `node_modules` or `apps/*/node_modules` is a symlink to another checkout's packages (the layout `scripts/lib/scratch-tree.test.mjs:205-215` explicitly supports) runs `node scripts/scratch-tree.mjs --install`, either because `borrowPackages` told them `Pass --install` on a lockfile mismatch or because `.claude/rules/testing.md` rule 7 tells them to pass `--install` before editing files under `node_modules`. MEDIUM, capped: upgrade to HIGH if worktree bootstrap scripts create symlinked `node_modules` across checkouts (check via `git grep -n 'node_modules' scripts/ ~/.claude/skills/worktree-bootstrap/`).

**Evidence** — `scripts/lib/scratch-tree.mjs:137-145`:

```js
if (at === undefined) carryUncommitted(root, tree)
if (install) {
  execFileSync('pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], {
    cwd: tree,
    // The caller reads the path from stdout.
    stdio: ['ignore', 2, 2],
  })
} else borrowPackages(root, tree)
```

**Failure mode** — Because `.gitignore` lists `node_modules/` with a trailing slash (matching directories only), `git ls-files --others --exclude-standard -z` reports a symlink named `node_modules` (at root or under `apps/*` / `packages/*`) as an untracked file, so `carryUncommitted` copies that symlink into `tree`. In default borrow mode, `borrowPackages` calls `linkPackages`, which runs `rmSync(to, { recursive: true, force: true })` first and replaces the symlink with a real folder. With `install: true`, `borrowPackages` does not run, so `pnpm install --frozen-lockfile --prefer-offline` runs while `tree/node_modules` and `tree/{apps,packages}/*/node_modules` are still symlinks to the external checkout. Running `node docs/reviews/phon-193/repro/install-through-linked-node-modules.mjs` proves all three failure modes:

1. With `CI=true` and symlinked `root/node_modules`, `pnpm install` prints `Recreating <external>` and wipes all installed packages inside the external checkout, leaving `tree/node_modules` as a symlink to it.
2. With `CI` unset and symlinked `root/node_modules` pointing to another checkout's real pnpm install, `pnpm` prints an interactive prompt to stderr, exits 0 because stdin is `'ignore'`, and silently leaves `tree/node_modules` symlinked to the other checkout's wrong packages, so edits under `tree/node_modules` mutate the other checkout.
3. With `CI` unset and symlinked `apps/server/node_modules`, `pnpm install` writes `.modules.yaml` directly through the symlink into the external checkout's folder and leaves `tree/apps/server/node_modules` as a symlink.

**Recommended fix** — Extract the workspace package directory scan into a shared `workspacePackages(tree)` helper and remove `node_modules` at the tree root and inside every real workspace package folder before invoking `pnpm install`:

```diff
--- a/scripts/lib/scratch-tree.mjs
+++ b/scripts/lib/scratch-tree.mjs
@@ -91,6 +91,17 @@ function linkPackages(root, from, to) {
   }
 }
 
+function workspacePackages(tree) {
+  const found = []
+  for (const group of ['apps', 'packages']) {
+    if (!isFolder(join(tree, group))) continue
+    for (const name of readdirSync(join(tree, group))) {
+      if (isFolder(join(tree, group, name))) found.push(join(group, name))
+    }
+  }
+  return found
+}
+
 /**
  * Lets `tree` use the packages installed in `root`, through folders of links. The folders are its
  * own, so a pnpm command that changes packages there changes the links and not the checkout: a
@@ -108,13 +119,10 @@ function borrowPackages(root, tree) {
   }
   linkPackages(root, join(root, 'node_modules'), join(tree, 'node_modules'))
   copyFileSync(installed, join(tree, BORROWED_LOCK))
-  for (const group of ['apps', 'packages']) {
-    if (!isFolder(join(tree, group))) continue
-    for (const name of readdirSync(join(tree, group))) {
-      const own = join(group, name, 'node_modules')
-      if (isFolder(join(tree, group, name)) && existsSync(join(root, own))) {
-        linkPackages(root, join(root, own), join(tree, own))
-      }
+  for (const pkg of workspacePackages(tree)) {
+    const own = join(pkg, 'node_modules')
+    if (existsSync(join(root, own))) {
+      linkPackages(root, join(root, own), join(tree, own))
     }
   }
 }
@@ -136,6 +144,12 @@ export function makeScratchTree(root, { at, install = false } = {}) {
     git(tree, 'checkout', '--quiet', '--detach', commit.trim())
     if (at === undefined) carryUncommitted(root, tree)
     if (install) {
+      for (const dir of [
+        'node_modules',
+        ...workspacePackages(tree).map((pkg) => join(pkg, 'node_modules')),
+      ]) {
+        rmSync(join(tree, dir), { recursive: true, force: true })
+      }
       execFileSync('pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], {
         cwd: tree,
         // The caller reads the path from stdout.
```

**Remediation brief**

- **Design intent:** Every `node_modules` folder in a scratch tree must belong exclusively to `tree`, never remain a symlink into `root` or another checkout. `workspacePackages(tree)` uses `isFolder` (`lstatSync().isDirectory()`) so a symlinked `apps`, `packages`, or workspace package directory is never traversed or modified behind its link. Unlinking `tree`'s own `node_modules` symlinks before `pnpm install` ensures `--install` starts from an empty install target without touching anything behind those symlinks; if `pnpm install` later fails, the outer `catch` removes `tree` completely while leaving external targets untouched.
- **Full surface:** `scripts/lib/scratch-tree.mjs:109-117` (`borrowPackages` workspace scan), `scripts/lib/scratch-tree.mjs:137-145` (`makeScratchTree` `--install` branch), `scripts/lib/scratch-tree.test.mjs` (add regression coverage for `--install` when `root/node_modules` and `root/apps/*/node_modules` are symlinks, both with `CI=true` and `CI` unset).
- **Must preserve:** Never traverse or unlink behind a symlinked `apps/`, `packages/`, or `packages/<name>` directory (`scripts/lib/scratch-tree.test.mjs:121-138` and `154-164`); keep `carryUncommitted` preserving arbitrary non-`node_modules` symlinks (`scripts/lib/scratch-tree.test.mjs:121-138`); keep `pnpm test:scripts` green.
- **Do not touch:** `carryUncommitted` symlink handling in `scripts/lib/scratch-tree.mjs:37-55` (A5 and A6 held); `.bin` shim copying in `scripts/lib/scratch-tree.mjs:74` (A13 cleared).
- **Proof:** `node docs/reviews/phon-193/repro/install-through-linked-node-modules.mjs` (exits 1 with 6 `FAIL:` lines on HEAD `363a649`; must exit 0 and print `PASS:` after the fix).

### 2. `linkPackages` resolves workspace links to the other checkout when `apps/*/node_modules` is a symlink — MEDIUM

- **Location:** `scripts/lib/scratch-tree.mjs:80-85`
- **Attribution:** Introduced on this branch. `git show cdfe49ed14c81f0eb1e21a3f79d0ba4d9b60814a:scripts/lib/scratch-tree.mjs` fails (new file), and `git log --oneline --reverse -S 'ofWorkspace' cdfe49e..HEAD` traces lines 80-85 to `678fe61` (`phon#193 pre-PR review 1 finding 2 rework: the guard refused pnpm commands that change nothing`).
- **Real-world trigger:** A developer or agent whose checkout shares installed packages from another checkout via `node_modules` and `apps/*/node_modules` symlinks runs `node scripts/scratch-tree.mjs`, then edits `packages/api-types` in the scratch tree (or compares against `--at origin/main`). Server and app imports silently read the other checkout's `packages/api-types` instead of the scratch tree's copy. MEDIUM, capped: upgrade to HIGH if worktree bootstrap scripts link `apps/*/node_modules` across checkouts (check via `git grep -n 'node_modules' scripts/ ~/.claude/skills/worktree-bootstrap/`).

**Evidence** — `scripts/lib/scratch-tree.mjs:80-85`:

```js
    else {
      const real = realpathSync(source)
      const inRoot = relative(realpathSync(root), real).split(sep)
      const ofWorkspace = inRoot[0] !== '..' && !inRoot.includes('node_modules')
      symlinkSync(ofWorkspace ? readlinkSync(source) : real, target)
    }
```

**Failure mode** — When `root/apps/server/node_modules` is a symlink to `other/apps/server/node_modules`, a relative workspace link inside it (`@phon/api-types -> ../../../../packages/api-types`) resolves via `realpathSync(source)` to `other/packages/api-types`. Computing `relative(realpathSync(root), real)` yields a path starting with `'..'`, so `ofWorkspace` evaluates to `false` and `linkPackages` writes an absolute symlink pointing to `other/packages/api-types` instead of preserving the relative link to `tree/packages/api-types`. Running `node docs/reviews/phon-193/repro/shared-app-workspace-link.mjs` proves that editing `tree/packages/api-types/index.js` to `'edited-in-scratch-tree'` still reads `'from-other-checkout'` through `tree/apps/server/node_modules/@phon/api-types`.

**Recommended fix** — Classify relative symlinks by resolving `readlinkSync(source)` logically against `dirname(source)` relative to `resolve(root)`, rather than through `realpathSync(source)` (which escapes `root` when the parent `node_modules` folder itself is a symlink):

```diff
--- a/scripts/lib/scratch-tree.mjs
+++ b/scripts/lib/scratch-tree.mjs
@@ -14,7 +14,7 @@ import {
   symlinkSync,
 } from 'node:fs'
 import { tmpdir } from 'node:os'
-import { dirname, join, relative, sep } from 'node:path'
+import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
 import { envWithoutGitDiscovery } from './repo-root.mjs'
 
 /** A problem the caller can solve, told in one line. */
@@ -66,6 +66,7 @@ const BORROWED_LOCK = 'node_modules/.borrowed-lock.yaml'
 function linkPackages(root, from, to) {
   rmSync(to, { recursive: true, force: true })
   mkdirSync(to)
+  const base = resolve(root)
   for (const name of readdirSync(from)) {
     const [source, target] = [join(from, name), join(to, name)]
     if (name === '.bin') cpSync(source, target, { recursive: true, verbatimSymlinks: true })
@@ -74,10 +75,13 @@ function linkPackages(root, from, to) {
     else if (name.startsWith('@')) linkPackages(root, source, target)
     else if (!existsSync(source)) symlinkSync(readlinkSync(source), target)
     else {
-      const real = realpathSync(source)
-      const inRoot = relative(realpathSync(root), real).split(sep)
-      const ofWorkspace = inRoot[0] !== '..' && !inRoot.includes('node_modules')
-      symlinkSync(ofWorkspace ? readlinkSync(source) : real, target)
+      const link = lstatSync(source).isSymbolicLink() ? readlinkSync(source) : null
+      const inRoot =
+        link !== null && !isAbsolute(link)
+          ? relative(base, resolve(dirname(source), link)).split(sep)
+          : null
+      const ofWorkspace = inRoot !== null && inRoot[0] !== '..' && !inRoot.includes('node_modules')
+      symlinkSync(ofWorkspace ? link : realpathSync(source), target)
     }
   }
 }
```

**Remediation brief**

- **Design intent:** Workspace package symlinks (`workspace:*` links such as `../../../../packages/api-types`) must stay relative in `tree` so `tree` always resolves workspace packages to its own copy, while third-party packages (`../../../node_modules/.pnpm/...`) resolve via `realpathSync(source)` to the owning checkout's `.pnpm` store. Checking `!isAbsolute(link)` and resolving `link` against `dirname(source)` (the logical path inside `root`) classifies relative workspace links accurately even when `root`'s `node_modules` or `apps/*/node_modules` is itself a symlink into another checkout, and also keeps external links in a scratch-tree-of-a-scratch-tree pointing to the original `.pnpm` store. If `root/apps/*/node_modules` were symlinked to a folder at a different nesting depth, relative links would already be broken in `root` itself.
- **Full surface:** `scripts/lib/scratch-tree.mjs:17` (`node:path` imports), `scripts/lib/scratch-tree.mjs:66-86` (`linkPackages`), `scripts/lib/scratch-tree.test.mjs` (extend the linked-packages test at lines 206-215 or add a test covering `apps/server/node_modules` linked to another checkout).
- **Must preserve:** Scratch-tree-of-a-scratch-tree resolution for both external and workspace packages (`scripts/lib/scratch-tree.test.mjs:217-229`); broken workspace symlink preservation (`scripts/lib/scratch-tree.test.mjs:196-203`); non-symlinked directories inside `node_modules` still link via `realpathSync(source)`; `pnpm test:scripts` stays green.
- **Do not touch:** `.bin` copying and dotfile skipping in `scripts/lib/scratch-tree.mjs:71-74` (A2, A3, A12, A13).
- **Proof:** `node docs/reviews/phon-193/repro/shared-app-workspace-link.mjs` (exits 1 with `AssertionError: expected ... got "from-other-checkout"` on HEAD `363a649`; must exit 0 and print `PASS:` after the fix).

## Reviewed and Dismissed

- held: `pnpm rebuild` and `pnpm rebuild esbuild` on a scratch tree whose borrowed `esbuild@0.28.2` had a `postinstall` script writing to `cwd` exited 0 and made zero changes to `root/node_modules` or `root/apps/server/node_modules`, because omitting `.pnpm` and `.modules.yaml` prevents `pnpm rebuild` from running lifecycle scripts in borrowed packages (A2).
- held: real-package `pnpm install --offline`, `install --force --offline`, `install --shamefully-hoist --offline`, `remove`, `prune`, and `up --offline` at root and `apps/server` all exited 0 with zero changes to `root/node_modules` or `root/apps/server/node_modules`; only the explicitly documented `--node-linker=hoisted` flag mutated `.pnpm` (A3).
- held: live Phon scratch tree passed `pnpm lint`, `pnpm typecheck`, `pnpm check:private`, `pnpm check:private --range origin/main..HEAD`, `pnpm --filter @phon/server build`, and `pnpm --filter @phon/app build` (iOS and Android `expo export`) (A4).
- held: `carryUncommitted` omitted `.env` after `git rm --cached .env` (while `.env` remained ignored on disk), omitted a staged-then-deleted file, and copied a `git add -N` file (A5).
- held: `carryUncommitted` handled tracked directory replaced by a regular file, Unicode/spaces/quotes/leading-dash filenames, nested `.gitignore` inside a new directory, and a committed nested symlink replaced by a case-changed parent directory on macOS APFS without touching anything behind the symlink (A6).
- held: `makeScratchTree` succeeded on a repo with no `refs/remotes/origin/*`, dropped uncommitted work under `--at HEAD`, rejected `--at` values `--all`, `-n`, and `""`, failed cleanly with temp-dir cleanup when `pnpm-lock.yaml` was absent, and prioritized `.pnpm/lock.yaml` over `.borrowed-lock.yaml` when both existed (A7).
- held: `scripts/scratch-tree.mjs` invoked from `/tmp` with nonexistent `GIT_DIR` and `GIT_WORK_TREE` succeeded cleanly, exited 2 on unknown options and extra positional arguments, and left zero temp folders after a bad `--at` ref (A9).
- held: 4 concurrent `node scripts/scratch-tree.mjs` invocations against the live Phon checkout all exited 0 and created 4 distinct scratch trees (A10).
- held: breaking a type in `tree/packages/api-types/src/index.ts` failed `pnpm --filter @phon/server typecheck` inside the live Phon scratch tree while leaving the checkout untouched (A11).
- held: `pnpm add --offline -D typescript@7.0.2` in `apps/server` of a real-package scratch tree exited 0 with zero mutations to `root/node_modules` or `root/apps/server/node_modules` (A12).
- cleared: `node_modules/.bin/*` and `apps/*/node_modules/.bin/*` shims all `exec` via `$basedir/../<pkg>/...` (which traverses `tree`'s per-package symlinks) rather than `../.pnpm/...`, so omitting `.pnpm` does not break copied shims (A13).
- cleared: `scripts/lib/scratch-tree.mjs:139` (`execFileSync('pnpm', ...)` without `envWithoutGitDiscovery()`) cannot mis-target git during `--install` because `package.json` and workspace `package.json` files define no git-running lifecycle scripts and Phon's lockfile has no git dependencies (A14).

## Verdict

Not ready to merge: 2 MEDIUM merge blockers proved by execution (Finding 1 and Finding 2, both in `scripts/lib/scratch-tree.mjs`). Fix both via `/pr-review-remediate docs/reviews/phon-193/pre-pr-review-3.md`.

## Remediation: 2026-12-29

| Finding    | Commit                                                                                                                   | Proof                                                                                                 | Verify verdict                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- | ------------------------------ |
| 1 (MEDIUM) | `1ea887e` phon#193 pre-PR review 3 finding 1: an install went through a link to another checkout's packages              | red to green: `node docs/reviews/phon-193/repro/install-through-linked-node-modules.mjs`, and 2 tests | fixed                          |
| 2 (MEDIUM) | `0588ea4` phon#193 pre-PR review 3 finding 2: an app's shared packages came from the other checkout its packages link to | red to green: `node docs/reviews/phon-193/repro/shared-app-workspace-link.mjs`, and 1 test            | fixed for the links pnpm makes |

Finding 1 is also the HIGH item listed under "Open, after the rework" in `pre-pr-review-1.md`. One step now removes each `node_modules` that came into the tree, before both ways to get packages.

### Known regressions, deferred

- LOW: a workspace link that leads through another `node_modules` (`apps/server/node_modules/types` to `node_modules/types` to `packages/types`) reaches the checkout's copy. Introduced by `0588ea4`, verdict "a chained workspace link now leads to the checkout's copy". pnpm makes no such link, and Phon's checkout has none.
- LOW: where an app's `node_modules` is a link to a folder at another depth, a workspace link in it leads nowhere. Introduced by `0588ea4`, verdict "a workspace link breaks when the linked folder is at another depth". Before, it led to the wrong copy.
