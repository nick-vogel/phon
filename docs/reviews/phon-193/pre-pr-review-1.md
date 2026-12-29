# Pre-PR review: phon#193 make a scratch tree without copying the checkout

**Branch:** `phon-193-scratch-tree` vs `origin/main` (merge-base `e243281e9a461e549af774c10320bf6f7a391df8`, Merge pull request #180 from nick-vogel/phon-10-shared-store)
**Reviewed at:** HEAD `86687e6eaed7cb3f69f98398690f86b98a9cdecd` (phon#193 make a scratch tree in half a second instead of copying the checkout) + 0 files with uncommitted changes, 0 untracked, 6 files total, +329 / −0
**Reviewed against:** nick-vogel/phon#193, `.claude/rules/`, and the global review rules. No brief and no plan docs found.
**Date:** 2026-12-29
**Reviewer:** Gemini through Antigravity (Gemini Neon (High)) + verify pass, `--fresh`

## What was verified and how

Every probe and live scratch-tree run used temporary directories under the OS temp dir and removed them on exit; the checkout's own files and `HEAD` were not modified.

| Check                                       | Method                                                                                                                                                                                                | Result                                                                                                                                                                                                   |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint (checkout)                             | `pnpm lint` (`biome check .`)                                                                                                                                                                         | Pass, 464 files                                                                                                                                                                                          |
| Private terms (checkout and range)          | `pnpm check:private` and `pnpm check:private --range origin/main..HEAD`                                                                                                                               | Pass                                                                                                                                                                                                     |
| Script tests (checkout)                     | `pnpm test:scripts`                                                                                                                                                                                   | Pass, 12 files / 177 tests (including 18 in `scratch-tree.test.mjs`)                                                                                                                                     |
| Live scratch-tree creation speed            | `node scripts/scratch-tree.mjs` from this linked worktree                                                                                                                                             | Pass, 661 ms idle (2.07 s under concurrent load); `git status --porcelain` empty                                                                                                                         |
| Checks inside a live scratch tree           | `pnpm lint`, `pnpm check:private`, `pnpm typecheck`, `pnpm --filter @phon/server build`                                                                                                               | All pass (`biome check .`: 464 files; all 3 packages typechecked; wrangler dry-run bundled)                                                                                                              |
| Full test suites inside a live scratch tree | `pnpm test` (`apps/server` Vitest + `node --test`, `apps/app` `node --test` + Jest) and `vitest run scripts/lib/scratch-tree.test.mjs scripts/lib/repo-root.test.mjs`                                 | Pass: 46 server Vitest files (969 tests), app unit + 20 Jest suites (180 tests), 2 script suites (22 tests)                                                                                              |
| App Expo export build inside scratch tree   | `pnpm --filter @phon/app build`                                                                                                                                                                       | Not run (full iOS + Android Expo export; server build and all app test/typecheck suites ran)                                                                                                             |
| Package-scoped pnpm guard bypass            | `node docs/reviews/phon-193/repro/subdir-pnpm-bypass.mjs` against real `pnpm` 10.13.1                                                                                                                 | Reproduced failure (Finding 1): `-C apps/server up`, `cd apps/server && pnpm up/prune/add` bypass root `.pnpmfile.cjs` and write into `root/node_modules`                                                |
| Root pnpm guard bypass                      | `node docs/reviews/phon-193/repro/root-pnpm-bypass.mjs` against real `pnpm` 10.13.1                                                                                                                   | Reproduced failure (Finding 2): `--reporter silent install`, `--loglevel info install`, `recursive install`, `m install`, and `it` bypass `.pnpmfile.cjs` and delete `root/node_modules/.pnpm/lock.yaml` |
| Ignored-file leak and broken symlink carry  | `node docs/reviews/phon-193/repro/carry-ignored-env.mjs`                                                                                                                                              | Reproduced failure (Finding 3): `.env` leaked on directory-over-file and nested git repo; dangling symlink dropped                                                                                       |
| Proposed fixes verified in temp repos       | Executed all 26 mutating + 7 non-mutating pnpm commands against fixed `.pnpmfile.cjs` + per-package copies, plus fixed `carryUncommitted` and Biome/git-status checks                                 | All 26 mutating commands refused with `root/node_modules/.pnpm/lock.yaml` intact; all 7 non-mutating commands allowed; `git status` empty; `pnpm lint` clean                                             |
| Base-checkout tautology oracle              | Not run (`git worktree add` stays out of non-Claude reviewer runs, and all code/test files on this branch are new at HEAD so they do not exist at `$BASE`). Reading audit performed over all 18 tests | 1 test-environment blind spot found (`scratch-tree.test.mjs:148-167`, folded into Finding 1); 0 removal tests; 0 tautologies                                                                             |

**Overall:** Creating a scratch tree from a linked worktree is fast (0.66 s idle) and every check and test suite (`lint`, `typecheck`, `check:private`, `test`, `test:scripts`, server `build`) passes inside it. However, the core safety invariant from phon#193 ("a package install is refused; the checkout's `node_modules` stays as it is") can be bypassed in two ways with real pnpm 10.13.1: package-scoped commands (`cd apps/server && pnpm up/prune/add` or `pnpm -C apps/server up`) never load the root `.pnpmfile.cjs`, and root-level installs with extra value flags (`--reporter silent`, `--loglevel info`, `--store-dir`) or aliases (`recursive install`, `m install`, `it`) slip past the argv parser and delete `root/node_modules/.pnpm/lock.yaml`. Fix Findings 1, 2, and 3 before opening the PR.

## Approach decisions

- **Guard workspace packages with per-package `.pnpmfile.cjs` copies excluded via unanchored `.pnpmfile.cjs` in `.git/info/exclude`, never by editing `.npmrc`.** Phon commits `.npmrc` at the repo root (`shared-workspace-lockfile=true`), so editing `.npmrc` would dirty `git status` in the scratch tree. Unanchored `.pnpmfile.cjs` in `.git/info/exclude` keeps `git status` clean, passes `biome check .`, and stops `makeScratchTree(tree, { install: true })` from carrying `.pnpmfile.cjs` into a second tree.
- **Pair `hooks.readPackage` with the top-level `process.argv` guard in `scripts/lib/no-installs.pnpmfile.cjs`.** `hooks.readPackage` stops every dependency-resolving install/add/up/prune/dedupe/it/recursive-install regardless of CLI flags or aliases without affecting `test`, `run`, `lint`, `typecheck`, or `exec`; the top-level `process.argv` guard covers commands that do not invoke `readPackage` (`ci`, `rebuild`, `remove`, `approve-builds`, `link`, `unlink`, `patch-commit`, `patch-remove`, bare `pnpm`).
- **Carry uncommitted files one non-directory entry at a time using `lstatSync`, `copyFileSync`, and `symlinkSync(readlinkSync(...))`.** Never recurse `cpSync` over a path from `git diff` or `git ls-files`, and do not pass dangling symlinks to `cpSync` (Node 26.3.0 throws `ENOENT` in `cpSyncCheckPaths` even with `verbatimSymlinks: true`).
- The guard treats a word after an option as a value it may be, and reads on, instead of listing the options that take a value (finding 2). It can refuse a harmless command too many, and never lets an install through for an option it does not know.
- What changed goes out of the scratch tree before anything new goes in (finding 3), since a path under a new link would lead out of the tree. A deleted path is never copied.

## Confirmed Issues

### 1. Package-scoped pnpm commands (`cd apps/<pkg>` or `pnpm -C apps/<pkg>`) bypass `.pnpmfile.cjs` and write into the checkout's `node_modules` — HIGH

- **Location:** `scripts/lib/scratch-tree.mjs:62-75` and `scripts/lib/scratch-tree.test.mjs:148-167`
- **Attribution:** introduced in `86687e6` (`phon#193 make a scratch tree in half a second instead of copying the checkout`). Neither file exists at `$BASE` `e243281` (`git show e243281:scripts/lib/scratch-tree.mjs` fails with `path 'scripts/lib/scratch-tree.mjs' exists on disk, but not in 'e243281'`).
- **Real-world trigger:** A developer or agent running a package-scoped pnpm command inside a scratch tree, such as `cd apps/server && pnpm add ...`, `cd apps/server && pnpm up`, `cd apps/server && pnpm prune`, or `pnpm -C apps/app up`. `scripts/lib/scratch-tree.test.mjs:155` explicitly lists `['-C', 'apps/app', 'up']` as a command the scratch tree refuses, proving this is an intended user path.

**Evidence**

```js
for (const group of ['apps', 'packages']) {
  if (!existsSync(join(tree, group))) continue
  for (const name of readdirSync(join(tree, group))) {
    const own = join(group, name, 'node_modules')
    if (existsSync(join(root, own))) {
      cpSync(join(root, own), join(tree, own), {
        recursive: true,
        verbatimSymlinks: true,
        // Vitest's and Vite's own caches.
        filter: (path) => !path.endsWith('node_modules/.vite'),
      })
    }
  }
}
copyFileSync(NO_INSTALLS, join(tree, '.pnpmfile.cjs'))
appendFileSync(join(tree, '.git/info/exclude'), '\n/node_modules\n/.pnpmfile.cjs\n')
```

And `scripts/lib/scratch-tree.test.mjs:148-157`:

```js
describe('the pnpm commands a scratch tree refuses', () => {
  const refused = (...args) => spawnSync('node', [NO_INSTALLS, ...args]).status !== 0

  it.each([
    [[]],
    [['install', '--frozen-lockfile']],
    [['--filter', '@phon/server', 'add', 'hono']],
    [['-w', 'remove', 'vitest']],
    [['-C', 'apps/app', 'up']],
  ])('refuses pnpm %j', (args) => {
```

**Failure mode** — In pnpm 10.13.1, package-scoped mutating commands (`add`, `remove`, `up`, `prune`, `rebuild`) invoked from a workspace package directory (or with `-C` / `--dir`) do not load `<tree>/.pnpmfile.cjs`; pnpm looks for `.pnpmfile.cjs` inside the target package directory. Running `node docs/reviews/phon-193/repro/subdir-pnpm-bypass.mjs` proves that `pnpm -C apps/server up --offline`, `cd apps/server && pnpm up --offline`, `cd apps/server && pnpm prune`, and `cd apps/server && pnpm add --offline nope` all skip `<tree>/.pnpmfile.cjs` under `CI=true`, and the first three exit 0 while writing `.pnpm-workspace-state-v1.json` directly into `root/node_modules` through the symlink. The existing test in `scratch-tree.test.mjs:155` missed this because it executed `node no-installs.pnpmfile.cjs -C apps/app up` directly rather than running `pnpm`, violating `tests-state-a-rule` (an environment that cannot observe the real behaviour without stating what it leaves uncovered).

**Recommended fix**

```diff
--- a/scripts/lib/scratch-tree.mjs
+++ b/scripts/lib/scratch-tree.mjs
@@ -61,7 +61,11 @@
   symlinkSync(realpathSync(join(root, 'node_modules')), join(tree, 'node_modules'))
   for (const group of ['apps', 'packages']) {
     if (!existsSync(join(tree, group))) continue
     for (const name of readdirSync(join(tree, group))) {
-      const own = join(group, name, 'node_modules')
+      const pkgDir = join(group, name)
+      if (existsSync(join(tree, pkgDir, 'package.json'))) {
+        copyFileSync(NO_INSTALLS, join(tree, pkgDir, '.pnpmfile.cjs'))
+      }
+      const own = join(pkgDir, 'node_modules')
       if (existsSync(join(root, own))) {
         cpSync(join(root, own), join(tree, own), {
           recursive: true,
@@ -71,7 +75,7 @@
     }
   }
   copyFileSync(NO_INSTALLS, join(tree, '.pnpmfile.cjs'))
-  appendFileSync(join(tree, '.git/info/exclude'), '\n/node_modules\n/.pnpmfile.cjs\n')
+  appendFileSync(join(tree, '.git/info/exclude'), '\n/node_modules\n.pnpmfile.cjs\n')
 }
```

In `scripts/lib/scratch-tree.test.mjs`, add a real `pnpm` test against a workspace fixture (with `pnpm-workspace.yaml` and `apps/server/package.json`) asserting that `CI=true pnpm -C apps/server up --offline`, `CI=true pnpm up --offline` (in `apps/server`), `CI=true pnpm prune` (in `apps/server`), and `CI=true pnpm add --offline nope` (in `apps/server`) all exit non-zero mentioning `--install` and leave `root/node_modules` untouched, while `pnpm test` in `apps/server` still succeeds. Also assert that `makeScratchTree(tree, { install: true })` from a scratch tree leaves no `.pnpmfile.cjs` at root or under `apps/server`.

**Remediation brief**

- **Design intent:** A borrowed scratch tree shares `root/node_modules` via symlink at the repo root and copies each workspace package's `node_modules` folder of relative links. Every mutating pnpm invocation anywhere in the scratch tree (root, workspace package directory, nested subdirectory such as `apps/server/src`, or via `-C`/`--dir`) must load `no-installs.pnpmfile.cjs` and fail before touching `root/node_modules`. Phon commits no `.pnpmfile.cjs` anywhere in the repo, and `.npmrc` is a committed file so `.npmrc` must remain untouched.
- **Full surface:** `scripts/lib/scratch-tree.mjs:62-75` (`borrowPackages` loop and `.git/info/exclude` line) and `scripts/lib/scratch-tree.test.mjs:137-167`.
- **Must preserve:** `git status --porcelain` stays empty in the scratch tree; `pnpm lint` (`biome check .`) passes in a live scratch tree with the same file count; `pnpm test` works from root, `apps/server`, and `apps/server/src`; making a scratch tree from another scratch tree (`makeScratchTree(tree)` and `makeScratchTree(tree, { install: true })`) works and carries no `.pnpmfile.cjs` into an `--install` tree. Suites: `pnpm test:scripts`, `pnpm lint`.
- **Do not touch:** `.npmrc` in the scratch tree (it is tracked in git, so modifying it would break `git status --porcelain` clean checks in `scratch-tree.test.mjs:81` and in real scratch trees). Do not touch `scripts/lib/scratch-tree.mjs:60` (`symlinkSync` of root `node_modules`).
- **Proof:** `node docs/reviews/phon-193/repro/subdir-pnpm-bypass.mjs` (exits 1 on HEAD, exits 0 after the fix).

### 2. Root-level pnpm installs with global value flags (`--loglevel`, `--reporter`, `--store-dir`) or aliases (`recursive`, `m`, `multi`, `it`, `install-test`) bypass `no-installs.pnpmfile.cjs` and rebuild the checkout's `node_modules` — HIGH

- **Location:** `scripts/lib/no-installs.pnpmfile.cjs:4-16`
- **Attribution:** introduced in `86687e6` (`phon#193 make a scratch tree in half a second instead of copying the checkout`). File does not exist at `$BASE` `e243281`.
- **Real-world trigger:** Any script or agent running `CI=true pnpm --reporter silent install`, `CI=true pnpm --loglevel warn install`, `CI=true pnpm --store-dir <dir> install`, `CI=true pnpm recursive install`, `CI=true pnpm m install`, or `CI=true pnpm it` in a scratch tree.

**Evidence**

```js
const CHANGES_PACKAGES = new Set(
  'add approve-builds ci dedupe i import install link ln patch-commit patch-remove prune rb rebuild remove rm un uninstall unlink up update upgrade'.split(
    ' ',
  ),
)
const TAKES_A_VALUE = new Set(['-C', '--dir', '-F', '--filter', '--filter-prod'])

const words = process.argv.slice(2)
const command = words.find((word, i) => !word.startsWith('-') && !TAKES_A_VALUE.has(words[i - 1]))
if (command === undefined || CHANGES_PACKAGES.has(command)) {
  throw new Error(
```

**Failure mode** — `words.find(...)` only skips the five flags in `TAKES_A_VALUE`; any other value-taking pnpm flag (such as `--reporter silent`, `--loglevel info`, or `--store-dir /tmp/store`) causes its value to be selected as `command`, which is not in `CHANGES_PACKAGES`. Likewise, `recursive`, `m`, `multi` (pnpm's recursive prefixes) and `it`, `install-test` (pnpm's install-then-test commands) are missing from the check. Running `node docs/reviews/phon-193/repro/root-pnpm-bypass.mjs` against real pnpm 10.13.1 proves that all five invocations bypass `no-installs.pnpmfile.cjs`, execute through the `node_modules` symlink, rewrite `root/node_modules`, and delete `root/node_modules/.pnpm/lock.yaml` (causing subsequent `makeScratchTree(root)` calls to fail with `has no packages installed`).

**Recommended fix**

```diff
--- a/scripts/lib/no-installs.pnpmfile.cjs
+++ b/scripts/lib/no-installs.pnpmfile.cjs
@@ -1,17 +1,43 @@
 // The `.pnpmfile.cjs` of a scratch tree whose `node_modules` is a link (`scratch-tree.mjs`). An
 // install there would rebuild the packages of the checkout the link points at: `pnpm install` asks
 // first, and under `CI=true` it does not ask (pnpm 10.13.1, 2026-12-29).
+const MESSAGE =
+  'this scratch tree borrows the packages of another checkout, so nothing can be installed here. Make one with `node scripts/scratch-tree.mjs --install`.'
 const CHANGES_PACKAGES = new Set(
-  'add approve-builds ci dedupe i import install link ln patch-commit patch-remove prune rb rebuild remove rm un uninstall unlink up update upgrade'.split(
+  'add approve-builds ci dedupe i import install install-test it link ln patch-commit patch-remove prune rb rebuild remove rm un uninstall unlink up update upgrade'.split(
     ' ',
   ),
 )
-const TAKES_A_VALUE = new Set(['-C', '--dir', '-F', '--filter', '--filter-prod'])
+const RECURSIVE = new Set(['recursive', 'm', 'multi'])
+const TAKES_A_VALUE = new Set([
+  '-C',
+  '--dir',
+  '-F',
+  '--filter',
+  '--filter-prod',
+  '--loglevel',
+  '--reporter',
+  '--store-dir',
+  '--virtual-store-dir',
+  '--modules-dir',
+  '--pnpmfile',
+  '--workspace-concurrency',
+  '--test-pattern',
+  '--changed-files-ignore-pattern',
+])
 
 const words = process.argv.slice(2)
-const command = words.find((word, i) => !word.startsWith('-') && !TAKES_A_VALUE.has(words[i - 1]))
+let command
+for (let i = 0; i < words.length; i++) {
+  const word = words[i]
+  if (word.startsWith('-') || TAKES_A_VALUE.has(words[i - 1])) continue
+  if (RECURSIVE.has(word)) continue
+  command = word
+  break
+}
 if (command === undefined || CHANGES_PACKAGES.has(command)) {
-  throw new Error(
-    'this scratch tree borrows the packages of another checkout, so nothing can be installed here. Make one with `node scripts/scratch-tree.mjs --install`.',
-  )
+  throw new Error(MESSAGE)
 }
+
+module.exports = {
+  hooks: {
+    readPackage() {
+      throw new Error(MESSAGE)
+    },
+  },
+}
```

**Remediation brief**

- **Design intent:** pnpm 10.13.1 loads `.pnpmfile.cjs` on every command (including `test`, `lint`, `typecheck`, `exec`), so the file cannot throw unconditionally at top level. Instead it uses two layers: (1) `hooks.readPackage` as a flag- and alias-independent hard stop for every dependency-resolving mutation (`install`, `add`, `up`, `prune`, `dedupe`, `install-test`, `it`, recursive installs), which pnpm never invokes for `test`, `run`, `lint`, `typecheck`, `exec`, `list`, or `why`; and (2) the top-level `process.argv` guard for mutating commands that do not invoke `readPackage` (`ci`, `rebuild`, `remove`, `approve-builds`, `link`, `unlink`, `patch-commit`, `patch-remove`, bare `pnpm`). Skipping `recursive`/`m`/`multi` only after checking `TAKES_A_VALUE` preserves `--filter m test` while refusing `pnpm recursive install`, `pnpm m install`, and bare `pnpm recursive`.
- **Full surface:** `scripts/lib/no-installs.pnpmfile.cjs:4-17` and `scripts/lib/scratch-tree.test.mjs:137-167` (add real `pnpm` test cases for `--reporter silent install`, `--loglevel info install`, `recursive install`, `m install`, and `it`).
- **Must preserve:** All non-mutating pnpm commands continue to exit 0, including `pnpm test`, `pnpm -r test`, `pnpm --filter @phon/server test`, `pnpm exec vitest run -t add`, `pnpm -s lint`, `pnpm typecheck`, `pnpm --filter @phon/server build`, and `pnpm recursive run test`. Note that under `--reporter silent`, pnpm suppresses stderr text while still exiting non-zero and leaving `root/node_modules/.pnpm/lock.yaml` untouched; tests for `--reporter silent` should assert non-zero exit and intact `root/node_modules/.pnpm/lock.yaml`. Suites: `pnpm test:scripts` and running `pnpm lint`, `pnpm typecheck`, `pnpm test` in a live scratch tree.
- **Do not touch:** The existing load-bearing header comment at `scripts/lib/no-installs.pnpmfile.cjs:1-3`.
- **Proof:** `node docs/reviews/phon-193/repro/root-pnpm-bypass.mjs` (exits 1 on HEAD, exits 0 after the fix).

### 3. `carryUncommitted` copies ignored files (including `.env`) when a tracked path becomes a directory or an untracked nested git repo exists, and drops uncommitted broken symlinks — MEDIUM

- **Location:** `scripts/lib/scratch-tree.mjs:37-45`
- **Attribution:** introduced in `86687e6` (`phon#193 make a scratch tree in half a second instead of copying the checkout`). File does not exist at `$BASE` `e243281`.
- **Real-world trigger:** An operator or agent who has an untracked nested git repo inside the checkout (such as a throwaway clone containing `.env` or `node_modules`), replaces a tracked file with a directory of the same name that contains an ignored `.env`, or has an uncommitted broken symlink. Rated MEDIUM because `.env` holds local secrets and phon#193 requires that ignored files such as a local env file are never carried over.

**Evidence**

```js
function carryUncommitted(root, tree) {
  const changed = git(root, 'diff', '--name-only', '--no-renames', '-z', 'HEAD')
  const created = git(root, 'ls-files', '--others', '--exclude-standard', '-z')
  for (const path of [...paths(changed), ...paths(created)]) {
    rmSync(join(tree, path), { recursive: true, force: true })
    if (existsSync(join(root, path))) {
      cpSync(join(root, path), join(tree, path), { recursive: true, verbatimSymlinks: true })
    }
  }
}
```

**Failure mode** — `git diff --name-only --no-renames -z HEAD` outputs the path of a tracked file that has been replaced by a directory, and `git ls-files --others --exclude-standard -z` outputs an untracked nested git repo as a directory path. For both, `existsSync(join(root, path))` is true and `cpSync(..., { recursive: true })` copies the entire directory including ignored `.env` and `node_modules` files. Conversely, `existsSync` follows symlinks and returns `false` for a dangling symlink, silently dropping uncommitted broken symlinks. Running `node docs/reviews/phon-193/repro/carry-ignored-env.mjs` reproduces all three failures on HEAD.

**Recommended fix**

```diff
--- a/scripts/lib/scratch-tree.mjs
+++ b/scripts/lib/scratch-tree.mjs
@@ -3,14 +3,17 @@
   appendFileSync,
   copyFileSync,
   cpSync,
   existsSync,
+  lstatSync,
+  mkdirSync,
   mkdtempSync,
   readdirSync,
   readFileSync,
+  readlinkSync,
   realpathSync,
   rmSync,
   symlinkSync,
 } from 'node:fs'
 import { tmpdir } from 'node:os'
-import { join } from 'node:path'
+import { dirname, join } from 'node:path'
 import { fileURLToPath } from 'node:url'
 import { envWithoutGitDiscovery } from './repo-root.mjs'
@@ -38,10 +41,14 @@
   const changed = git(root, 'diff', '--name-only', '--no-renames', '-z', 'HEAD')
   const created = git(root, 'ls-files', '--others', '--exclude-standard', '-z')
   for (const path of [...paths(changed), ...paths(created)]) {
-    rmSync(join(tree, path), { recursive: true, force: true })
-    if (existsSync(join(root, path))) {
-      cpSync(join(root, path), join(tree, path), { recursive: true, verbatimSymlinks: true })
-    }
+    const src = join(root, path)
+    const dest = join(tree, path)
+    rmSync(dest, { recursive: true, force: true })
+    const stat = lstatSync(src, { throwIfNoEntry: false })
+    if (!stat || stat.isDirectory()) continue
+    mkdirSync(dirname(dest), { recursive: true })
+    if (stat.isSymbolicLink()) symlinkSync(readlinkSync(src), dest)
+    else copyFileSync(src, dest)
   }
 }
```

**Remediation brief**

- **Design intent:** `carryUncommitted` replays working-tree differences from `root` onto `tree` without ever copying git-ignored files. Both `git diff --name-only HEAD` and `git ls-files --others --exclude-standard` enumerate individual non-ignored file/symlink paths; a directory entry appears only when a tracked file was replaced by a directory (whose non-ignored files are already listed individually by `ls-files`) or for an untracked nested git repository (Phon has no submodules). Skipping directories removes the tracked file from `tree` and lets `ls-files` copy only the non-ignored files inside it. Using `symlinkSync(readlinkSync(src), dest)` instead of `cpSync` is required because Node 26.3.0's `cpSync` throws `ENOENT` in `cpSyncCheckPaths` on dangling symlinks even with `verbatimSymlinks: true`.
- **Full surface:** `scripts/lib/scratch-tree.mjs:1-16, 37-45` and `scripts/lib/scratch-tree.test.mjs:62-75` (add test assertions covering a tracked file replaced by a directory with an ignored `.env`, an untracked nested git repo with `.env`, and an uncommitted broken symlink).
- **Must preserve:** Carrying staged, unstaged, deleted, and untracked files (including filenames with spaces and files in newly created nested directories), and keeping ignored files out. Suites: `pnpm test:scripts` (`scripts/lib/scratch-tree.test.mjs`).
- **Do not touch:** `borrowPackages`'s `cpSync` on `apps/*/node_modules` (`scripts/lib/scratch-tree.mjs:66-72`), which legitimately copies a directory of valid pnpm symlinks.
- **Proof:** `node docs/reviews/phon-193/repro/carry-ignored-env.mjs` (exits 1 on HEAD, exits 0 after the fix).

### 4. Caller-solvable errors in `makeScratchTree` (`--at` unknown commit or commit without `pnpm-lock.yaml`) exit 2 with duplicated raw errors instead of `ScratchTreeError` (exit 1) — LOW

- **Location:** `scripts/lib/scratch-tree.mjs:57, 90-95` and `scripts/scratch-tree.mjs:19-23`
- **Attribution:** introduced in `86687e6` (`phon#193 make a scratch tree in half a second instead of copying the checkout`).
- **Real-world trigger:** Passing a mistyped or unfetched ref to `--at` (for instance `node scripts/scratch-tree.mjs --at origin/typo` or `--at ""`), or pointing `--at` at an early commit that has no `pnpm-lock.yaml`.

**Evidence**

```js
const commit = git(root, 'rev-parse', '--verify', '--end-of-options', `${at ?? 'HEAD'}^{commit}`)
```

```js
const wanted = readFileSync(join(tree, 'pnpm-lock.yaml'), 'utf8')
```

**Failure mode** — `scripts/scratch-tree.mjs:23` maps `ScratchTreeError` ("A problem the caller can solve, told in one line") to exit 1 and unexpected errors to exit 2. When `--at` names an unknown ref, `execFileSync` prints `fatal: Needed a single revision` directly to stderr and then throws a plain `Error` whose message repeats the same text, so `scratch-tree.mjs` prints it twice and exits 2 (unlike `scripts/check-release-tag.mjs:33-34`, which exits 1 with `git knows no commit ${commit}.`). When `--at` names a commit without `pnpm-lock.yaml`, `readFileSync` throws a raw `ENOENT` and exits 2 instead of throwing `ScratchTreeError`.

**Recommended fix**

```diff
--- a/scripts/lib/scratch-tree.mjs
+++ b/scripts/lib/scratch-tree.mjs
@@ -1,4 +1,4 @@
-import { execFileSync } from 'node:child_process'
+import { execFileSync, spawnSync } from 'node:child_process'
 import {
   appendFileSync,
@@ -54,6 +54,12 @@
   if (!existsSync(installed)) {
     throw new ScratchTreeError(`${root} has no packages installed. Run \`pnpm install\` there.`)
   }
-  const wanted = readFileSync(join(tree, 'pnpm-lock.yaml'), 'utf8')
+  const lockfile = join(tree, 'pnpm-lock.yaml')
+  if (!existsSync(lockfile)) {
+    throw new ScratchTreeError(
+      `this tree has no pnpm-lock.yaml, so it cannot borrow packages from ${root}. Pass --install.`,
+    )
+  }
+  const wanted = readFileSync(lockfile, 'utf8')
   if (readFileSync(installed, 'utf8') !== wanted) {
@@ -87,13 +93,16 @@
 export function makeScratchTree(root, { at, install = false } = {}) {
   const tree = realpathSync(mkdtempSync(join(tmpdir(), 'phon-scratch-')))
   try {
-    const commit = git(
-      root,
-      'rev-parse',
-      '--verify',
-      '--end-of-options',
-      `${at ?? 'HEAD'}^{commit}`,
-    )
+    const ref = at ?? 'HEAD'
+    const resolved = spawnSync('git', ['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`], {
+      cwd: root,
+      encoding: 'utf8',
+      env: envWithoutGitDiscovery(),
+    })
+    if (resolved.status !== 0) {
+      throw new ScratchTreeError(`git knows no commit ${ref}.`)
+    }
+    const commit = resolved.stdout
     git(root, 'clone', '--quiet', '--shared', '--no-checkout', root, tree)
```

**Remediation brief**

- **Design intent:** `ScratchTreeError` represents a caller-solvable refusal (exit 1, one clear line on stderr), mirroring `scripts/check-release-tag.mjs:33-34` and `scripts/lib/cli.mjs` (exit 1 on refusal, exit 2 on invalid CLI usage or unexpected failure). Checking `rev-parse` with `spawnSync` and `--quiet` prevents duplicated git stderr output and exits 1 with a single actionable line.
- **Full surface:** `scripts/lib/scratch-tree.mjs:1, 57, 90-95` and `scripts/lib/scratch-tree.test.mjs:120-127` (plus a CLI test for `scripts/scratch-tree.mjs` covering exit 1 on unknown `--at` and exit 2 on unknown option/positional arg).
- **Must preserve:** The temporary folder `tree` is still removed on error (`readdirSync(trees)` stays `[]`); `scripts/scratch-tree.mjs` still exits 2 on unknown options (`--unknown`) or unexpected positional arguments (`origin/main`). Suites: `pnpm test:scripts`.
- **Do not touch:** The `--end-of-options` guard on `rev-parse` (prevents refs starting with `-` from being parsed as flags).
- **Proof:** `node scripts/scratch-tree.mjs --at no-such-commit; echo "exit=$?"` prints `fatal: Needed a single revision` twice and `exit=2` on HEAD; after the fix it prints `scratch-tree: git knows no commit no-such-commit.` once and `exit=1`.

### 5. Comment hygiene — LOW (aggregated)

- `scripts/scratch-tree.mjs:7` — `// It takes a fraction of a second, where a copy of the checkout takes 16 to 55.` → add the date and source (`// Took 0.5 s on 2026-12-29, where a copy of the checkout took 16 to 55 s (phon#193).`) or drop the un-sourced numbers, per `comments-must-be-load-bearing`.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- **Root Vitest writing cache files into `root/node_modules/.vitest-cache` through the symlink** — executed Vitest inside a live scratch tree; it added two path-hashed files under `node_modules/.vitest-cache` without altering `.pnpm`, `lock.yaml`, installed packages, or `git status`. Expected behaviour of symlinking `node_modules`, and keys include absolute paths so entries do not collide.
- **`pnpm lint` (`biome check .`) and `pnpm check:private` with untracked `.pnpmfile.cjs` and symlinked `node_modules`** — verified in a live scratch tree: `git status --porcelain` is empty, `biome check .` scans the exact same 464 files and passes (including with per-package `.pnpmfile.cjs` files), and `pnpm check:private` passes.
- **Linked git worktrees as `root` (`.git` is a file)** — verified directly on this linked worktree: `git clone --shared` writes the common object store path into `.git/objects/info/alternates` and every suite and check passes inside the scratch tree.
- **Checkout with no `origin` remote or no `refs/remotes/origin/*` refs** — verified in a fresh local git repo with no remotes: `git fetch --quiet origin +refs/remotes/origin/*:refs/remotes/origin/*` is a no-op and `makeScratchTree` succeeds.
- **Cleanup fallback in `makeScratchTree` `catch` block (`test-every-fallback-path`)** — verified in `scripts/lib/scratch-tree.test.mjs:120-127`, which exercises three throws, asserts the original error surfaces, and asserts `trees` is empty.
- **`CLAUDE.md` alongside `AGENTS.md` at repo root** — `CLAUDE.md` contains only `@AGENTS.md` (an include pointer, not a competing rules file).
- **Workspace groups hardcoded as `['apps', 'packages']`** — matches Phon's `pnpm-workspace.yaml` (`apps/*`, `packages/*`).

## Minor / nits

- `scripts/scratch-tree.mjs:1` — omits the `#!/usr/bin/env node` shebang that every other top-level CLI script in `scripts/` carries.
- `scripts/lib/scratch-tree.mjs:70` — the `cpSync` filter excludes `node_modules/.vite` but not `node_modules/.vite-temp`, which exists in `apps/server/node_modules/.vite-temp` and holds transient Vite files during concurrent runs.
- `scripts/lib/scratch-tree.mjs:103` — `execFileSync('pnpm', ...)` under `--install` omits `env: envWithoutGitDiscovery()` (harmless for Phon's `onlyBuiltDependencies: [esbuild, workerd]`, though inconsistent with `git()`).
- `scripts/lib/scratch-tree.mjs:97` — `git clone --shared` seeds `tree`'s `refs/remotes/origin/*` from `root`'s local branches before `git fetch` overwrites the ones present on `origin`, so local-only branches in `root` appear under `origin/*` in `tree` (`origin/main` is unaffected).
- `scripts/scratch-tree.mjs` — has no direct CLI invocation test in `scripts/lib/scratch-tree.test.mjs` (addressed alongside Finding 4).

## Test quality

Tests added: 18 (in `scripts/lib/scratch-tree.test.mjs`) · green against `$BASE`: not run (non-Claude run without `git worktree add`, and all code/test files are new at HEAD) · removal tests found: 0 · tautology shapes found: 0 · environment blind spots found: 1 (`describe('the pnpm commands a scratch tree refuses')` at `scripts/lib/scratch-tree.test.mjs:148-167` invokes `node no-installs.pnpmfile.cjs` directly instead of `pnpm`, so its `-C apps/app up` case passed green while real `pnpm -C apps/server up` bypassed `.pnpmfile.cjs` entirely; covered in Finding 1 and Finding 2).

## Before opening the PR

- **CI readiness:** `pnpm lint`, `pnpm check:private`, `pnpm check:private --range origin/main..HEAD`, `pnpm test:scripts`, `pnpm typecheck`, `pnpm test`, and `pnpm --filter @phon/server build` all pass on HEAD. Re-run `pnpm lint`, `pnpm check:private`, and `pnpm test:scripts` after fixing Findings 1 to 3.
- **Commit hygiene:** Working tree is clean at `86687e6` (aside from this review doc and its `repro/` scripts). Commit this review doc and `repro/` scripts if keeping the audit trail in the PR, or follow the repo's review-doc commit convention (`phon#193 pre-PR review 1`).
- **Likely reviewer asks:** Proof that real `pnpm` package-scoped commands (`-C apps/server`, `cd apps/server`) and flag/alias variants (`--reporter silent`, `--loglevel`, `recursive`, `it`) are refused without modifying `root/node_modules`, and proof that `carryUncommitted` cannot leak `.env` through directory replacement or nested repos.

## Verdict

**Not ready to open a PR.** Fix **Finding 1 (HIGH)**, **Finding 2 (HIGH)**, and **Finding 3 (MEDIUM)** before opening the PR; Findings 4 and 5 (LOW) are optional cleanups that can be fixed in the same pass or deferred to follow-up tickets.

## Remediation: 2026-12-29

| Finding    | Commit                                                                                                                    | Proof                                                                                                                    | Comments added | Verify verdict                                                                |
| ---------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | -------------- | ----------------------------------------------------------------------------- |
| 1 (HIGH)   | `f5c47ce` phon#193 pre-PR review 1 finding 1: a pnpm command in a package's folder never read the guard                   | red to green: `node docs/reviews/phon-193/repro/subdir-pnpm-bypass.mjs`, and the test that runs pnpm itself in nine ways | 2              | fixed, and introduced: the guard file is written through a link               |
| 2 (HIGH)   | `201c0c6` phon#193 pre-PR review 1 finding 2: an install with other options, or under another name, passed the guard      | red to green: `node docs/reviews/phon-193/repro/root-pnpm-bypass.mjs`, and 4 rows of the command table                   | 4              | half-fixed, and introduced: `dlx` and a script after `-s` or `-w` are refused |
| 3 (MEDIUM) | `66e9964` phon#193 pre-PR review 1 finding 3: ignored files in a new folder were carried over, and a broken link was lost | red to green: `node docs/reviews/phon-193/repro/carry-ignored-env.mjs`, and 3 tests                                      | 2              | half-fixed: one path that differs only in case still deletes outside the tree |
| 4 (LOW)    | not fixed                                                                                                                 |                                                                                                                          |                | deferred, for the end report                                                  |
| 5 (LOW)    | not fixed                                                                                                                 |                                                                                                                          |                | deferred, for the end report                                                  |

The verify pass found more than 2 introduced defects, so the round stopped without a rework, and Nick decides how to go on.

### Known regressions, deferred

- MEDIUM: where `packages/<name>`, or `packages` itself, is a link out of the tree to a folder with a `package.json`, the guard file is written into that folder. Introduced by `f5c47ce`, verdict "introduced: the guard file is written through a link", not fixed because of the tripwire.
- MEDIUM: `pnpm dlx` is refused, since pnpm hands the hook to its own install in its cache. Introduced by `201c0c6`, verdict "`pnpm dlx` no longer works", not fixed because of the tripwire.
- MEDIUM: a script or binary after an option without a value is refused when its own arguments hold an install word, as in `pnpm -s vitest -t remove`. Introduced by `201c0c6`, verdict "scripts and binaries after a flag that takes no value are refused", not fixed because of the tripwire.
- LOW: `pnpm --filter test rebuild` passes the guard when a package is named `test`. Introduced by `201c0c6`, not fixed because of the tripwire. No package here has such a name.

### Open, from before this round

- MEDIUM: where a committed link `l` became a staged folder `L`, a file behind the link is deleted on a disk that ignores case (`scripts/lib/scratch-tree.mjs`, the first loop of `carryUncommitted`). It was there before the round too.
- LOW: from inside `<tree>/node_modules/<package>`, pnpm works in the real checkout, so no guard in the tree stops it. `--pnpmfile` turns the guard off too.

## Rework: 2026-12-29

Nick granted one more round after the stop. It replaced the guard file. The tree now has `node_modules` folders of its own, filled with links to the installed packages, so an install there works on the tree and no command has to be refused.

| Item from the lists above                               | Commit                        | Proof                                                       |
| ------------------------------------------------------- | ----------------------------- | ----------------------------------------------------------- |
| MEDIUM, written through a linked folder                 | `5e33837`, tests in `861b505` | red to green: the tests on links in `scratch-tree.test.mjs` |
| MEDIUM, `pnpm dlx` refused                              | `678fe61`                     | run in a real tree: exit 0                                  |
| MEDIUM, a script after `-s` or `-w` refused             | `678fe61`                     | run in a real tree: exit 0                                  |
| LOW, `--filter test rebuild` passed the guard           | `678fe61`                     | no guard is left, and `rebuild` leaves the checkout alone   |
| MEDIUM, a link that became a folder with other capitals | `194a0c8`                     | red to green: the test of that name                         |

A full `CI=true pnpm install`, a `rebuild` and a `remove` in real trees left all 77,632 entries of the checkout's packages the same (type, size, time and link target). Two repros of review 1 expected a refusal. They now check that the checkout is unchanged, and both still fail on `86687e6`.

The scoped verify pass at `861b505` confirmed these items. It also found two defects of the rework that `1206166` fixes: a deleted workspace package stopped the script (MEDIUM), and the docs called every pnpm command safe, while `--node-linker=hoisted` cleans the borrowed packages (MEDIUM).

### Known regressions, deferred, after the rework

- LOW: a command in `node_modules/.bin` that is a link leads nowhere in the tree. Introduced by `678fe61`, verdict "commands that are links break in the tree". All 24 of Phon's are scripts.

### Open, after the rework

Each item at MEDIUM or higher in this list is closed since. "The open items, closed" below names the commits.

- HIGH, older than the rework: with `--install`, a `node_modules` in the checkout that is itself a link is carried into the tree as new work, since `node_modules/` in `.gitignore` names folders only. Under `CI=true` the install then rebuilds the packages the link leads to (`scripts/lib/scratch-tree.mjs`, `carryUncommitted`). Verdict: "`--install` rebuilds another checkout's packages when `node_modules` is a link".
- MEDIUM, older for `--install`: where `packages/<name>` is a link out of the tree, a `pnpm install` in the tree writes a `node_modules` behind it. Git tracks no links here.
- MEDIUM: a second tree cannot be made from a tree after `pnpm add`, `remove` or `prune` there. The script says so and points at `--install`.
- LOW: a link hidden with `git update-index --assume-unchanged` is written through; making a tree refreshes the checkout's `.git/index`; an absolute link to a workspace package leads to the checkout's copy.

### The open items, closed: 2026-12-29

Nick asked for the three items at MEDIUM or higher under "Open, after the rework" to be fixed before the merge. None of them is open now.

| Item                                                                      | Commit                          | Proof                                                                                                                                                                     |
| ------------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HIGH, `--install` through a `node_modules` that is a link                 | `1ea887e` (review 3, finding 1) | red to green: `node docs/reviews/phon-193/repro/install-through-linked-node-modules.mjs`, and 2 tests                                                                     |
| MEDIUM, a package folder that is a link out of the tree                   | `8de4694`                       | red to green: 4 tests. The script refuses such a checkout, in both modes, and removes what it made                                                                        |
| MEDIUM, a tree made from a tree where pnpm installed for one folder alone | `b22076e`                       | the refusal is right, since the packages are not all there. A test holds the way out: `--install` works from such a tree. The script's header and `testing.md` now say so |

A scoped verify pass at `2258bce` found both fixes good for Phon and nothing at MEDIUM or higher. `d93e1c5` and `eb9d93c` close three of its four LOWs: a package behind a linked folder of packages was not checked, the message was wrong for an absolute link into the checkout, and the script's header said "needs" where "can need" is true. One stays open:

- LOW: a relative link that leads out of the checkout leads nowhere in the tree, so the tree is made without that package. Nothing is written behind it.
