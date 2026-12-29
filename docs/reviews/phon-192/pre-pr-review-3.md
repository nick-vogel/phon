# Pre-PR review: phon#192 share compiled packages between checkouts (adversarial)

**Branch:** `phon-192-shared-packages-cache` vs `origin/main` (merge-base `e243281e9a461e549af774c10320bf6f7a391df8`, `Merge pull request #180 from nick-vogel/phon-10-shared-store`)
**Reviewed at:** HEAD `0fa4e67c7bbdac9eda2663ac8ebd2e41fa0e8f3a` (`phon#192 pre-PR review 2`), clean working tree, 9 files total, +1145 / −2
**Reviewed against:** [phon#192](https://github.com/nick-vogel/phon/issues/192), `AGENTS.md`, `.claude/rules/public-repository.md`, `.claude/rules/testing.md`
**Date:** 2026-12-29
**Reviewer:** Gemini Neon (high), adversarial pass

## What was verified and how

| Check                                                                | Method                                                                                                                                                                                                                                                                        | Result                                                                                                                                                                                                                                      |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Checkout and baseline                                                | `review-source`, `git merge-base origin/main HEAD`, `git status --porcelain`, `git diff --name-status`                                                                                                                                                                        | Clean tree at `0fa4e67`. 4 code/doc files (`README.md`, `apps/app/jest.config.js`, `apps/app/test/router/shared-transforms.js`, `apps/app/test/shared-transforms.test.ts`) plus prior review docs.                                          |
| Unit test suite                                                      | `pnpm --filter @phon/app exec node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test test/shared-transforms.test.ts`                                                                                                                                                      | Passed (27/27).                                                                                                                                                                                                                             |
| App typecheck                                                        | `pnpm --filter @phon/app typecheck`                                                                                                                                                                                                                                           | Passed (`tsc --noEmit -p . && tsc --noEmit -p test/router`).                                                                                                                                                                                |
| A1. Concurrent `worker_threads` writes & corrupt JSON recovery       | `node docs/reviews/phon-192/repro/worker-threads-write.cjs`                                                                                                                                                                                                                   | **Broke.** 4 worker threads sharing `process.pid` hit 45–57 `ENOENT` rename errors and left 7 truncated JSON files in the store; subsequent `share` runs crashed with uncaught `SyntaxError` on truncated entry and compiler-list JSON.     |
| A2. Unwritable store directory                                       | `node docs/reviews/phon-192/repro/readonly-store.cjs`                                                                                                                                                                                                                         | **Broke.** `openStore()` threw uncaught `EACCES` on a `0o555` store root instead of falling back to unshared compilation.                                                                                                                   |
| A3. `options.extends` and local `options.plugins`                    | `node docs/reviews/phon-192/repro/babel-extends-plugins.cjs`                                                                                                                                                                                                                  | **Broke.** Real `babel-jest` with `options.extends` (outside `appRoot`'s ancestors) or a local file in `options.plugins` served stale `"V1"` output after checkout 2 changed the plugin to `"V2"`.                                          |
| A4. `portable()` when Jest runs from repo root                       | `node docs/reviews/phon-192/repro/root-cwd-portable.cjs` and `./apps/app/node_modules/.bin/jest --config apps/app/jest.config.js test/router/signed-out-start.test.tsx`                                                                                                       | **Broke.** `options.root` and `options.babelrcRoots` have no trailing slash when `cwd` is the repo root, so `pack()` kept each checkout's absolute path and created separate unshared store folders (58 s cold compile from repo root).     |
| A5. Async transform path (`processAsync`)                            | `node docs/reviews/phon-192/repro/process-async.cjs`                                                                                                                                                                                                                          | **Broke.** `createTransformer` exposes `babel-jest`'s unwrapped `processAsync`, which bypasses the store in `share` mode, skips verification on direct `processAsync` calls in `verify` mode, and double-compiles after `getCacheKeyAsync`. |
| A6. Inline source map with missing `map`                             | `node docs/reviews/phon-192/repro/serialize-inline-map.cjs`                                                                                                                                                                                                                   | **Broke.** When `code` ends with an inline `//# sourceMappingURL=...` and `map` is `undefined`, `deserialize()` crashes with `TypeError`; when `map` is `null`, it overwrites the inline map with `base64("null")`.                         |
| A7. Real two-checkout sharing of Phon packages                       | Compiled 15 real Phon package files (including worklet files in `react-native-reanimated` and `@kesha-antonov/react-native-chat`, plus `expo-router`, `@sentry/react-native`, `expo-constants`, `@expo/ui`) across two real checkouts using real `jest-expo` and `babel-jest` | **Held.** All 15 files hit one shared store folder, returned byte-identical `code` and `map` to fresh Babel in the second checkout, and passed `PHON_JEST_STORE=verify`.                                                                    |
| A8. `BROWSERSLIST_CONFIG` & real `babel-jest` `sourceMaps: 'inline'` | Ran real `babel-jest` + `babel-preset-expo` while editing `BROWSERSLIST_CONFIG` and passing `sourceMaps: 'inline'`                                                                                                                                                            | **Held.** `babel-jest` enforces `sourceMaps: 'both'`; `babel-preset-expo` on `ios` uses Hermes config without browserslist lowering.                                                                                                        |
| A9. `PHON_JEST_STORE=verify` with `jest --no-cache`                  | Ran `shareTransforms` in `verify` mode with `config.cache: false` against a spoiled entry                                                                                                                                                                                     | **Held.** Left the store alone as documented (`jest --no-cache` skips the store).                                                                                                                                                           |
| A10. Real Jest cache keys (`CI=1` vs `share`, `off`, `verify`)       | Loaded real `jest-config` (`readConfig`) + `@jest/transform` (`createScriptTransformer`) and compared `_getCacheKey` / `_getCacheKeyAsync` across app `.ts`, instrumented `.ts`, package `.js`, and asset `.png`                                                              | **Held.** Identical cache keys across `CI=1` (preset), `share`, `off`, and `verify` for every transformed file type in `apps/app`.                                                                                                          |
| A11. Real Jest `--coverage` (`babel` and `v8`)                       | Ran `readConfig({ coverage: true })` + `ScriptTransformer.transform` on a real `.pnpm` package with both `babel` and `v8` coverage providers                                                                                                                                  | **Held.** Both providers pass `collectCoverage: true` to `transformOptions`, so `entryOf()` returns `null` and leaves the store untouched.                                                                                                  |
| A12. `openStore` 30-day boundary & `CI` guard                        | Tested 30-day minus 1 s retention boundary and checked `vitest.config.mjs` `process.env.CI` convention                                                                                                                                                                        | **Held.** Entry at 30 days minus 1 s is retained; `if (process.env.CI)` matches `vitest.config.mjs:10`.                                                                                                                                     |

**Overall:** Real two-checkout sharing, Jest cache-key preservation, and `--coverage` isolation hold for Phon's standard `pnpm --filter @phon/app test` flow. Six breaks were proved by execution: three MEDIUM (a `worker_threads` temp-file write race that corrupts the machine-wide store and crashes all checkouts on subsequent JSON reads, an uncaught `EACCES` crash when the cache directory is read-only/sandboxed, and `configuresBabel` missing `options.extends` and local `options.plugins`) and three LOW (unpacked `options.root` when Jest runs from the repo root, unwrapped `processAsync`, and `serialize`/`deserialize` mishandling an inline source map when `map` is absent). Fix the three MEDIUM breaks before merging.

## Confirmed Issues

### 1. Concurrent worker threads collide on `${file}.${process.pid}` in `write()` and publish corrupt JSON that permanently crashes every checkout — MEDIUM

- **Location:** `apps/app/test/router/shared-transforms.js:140-145,172-177,304`
- **Attribution:** Introduced — `git show e243281e9a461e549af774c10320bf6f7a391df8:apps/app/test/router/shared-transforms.js` does not exist; `write()` and `deserialize()` were added in `fdaa86e` (`phon#192 share compiled packages between the checkouts' router tests`) and `makeCompiler.has()` in `5c69174` (`phon#192 pre-PR review 1 finding 1: an entry was used without a look at the compiler that made it`).
- **Real-world trigger:** Running Jest with `--workerThreads` (or `workerThreads: true`) against a cold or partially warm store causes parallel worker threads inside one Node process to share `process.pid` while compiling the same shared packages (`react-native`, `expo-router`, etc.). Once one thread renames a temp file mid-write by another thread, a truncated JSON file lands in `~/Library/Caches/phon/jest-packages` and causes every subsequent normal `pnpm test` across all checkouts on the machine to fail with uncaught `SyntaxError` until the user manually deletes the cache directory.

**Evidence** — `apps/app/test/router/shared-transforms.js:140-145,172-177,304`:

```js
    has(name) {
      if (!same.has(name)) {
        const files = JSON.parse(read(listOf(name)) ?? 'null')
        same.set(name, files?.every(([file, hash]) => hashOf(file) === hash) ?? false)
      }
      return same.get(name)
    },
```

```js
function write(file, text) {
  const partial = `${file}.${process.pid}`
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(partial, text)
  fs.renameSync(partial, file)
}
```

```js
      const stored = find(entry)
      if (stored !== null && mode !== 'verify') return deserialize(entry.store.unpack(stored))
```

**Failure mode** — Four Node `worker_threads` invoking `shareTransforms.process()` concurrently on a cold store collide on `${file}.${process.pid}`: `fs.renameSync` throws 45–57 `ENOENT` errors and publishes truncated JSON files into the store (7 corrupted files observed in one run). On any subsequent `share` run, `JSON.parse` in `makeCompiler.has()` or `deserialize()` throws uncaught `SyntaxError: Unterminated string in JSON` instead of treating the corrupt file as a cache miss.

**Recommended fix** — Include `threadId` and random bytes in `partial`, clean up `partial` if `writeFileSync`/`renameSync` throws, and treat unparseable JSON in `makeCompiler.has()` and `share`-mode `deserialize()` as a cache miss so the store self-heals on recompile:

```diff
-const { createHash } = require('node:crypto')
+const { createHash, randomBytes } = require('node:crypto')
 const fs = require('node:fs')
 const os = require('node:os')
 const path = require('node:path')
+const { threadId } = require('node:worker_threads')
```

```diff
+function parseJson(text) {
+  try {
+    return JSON.parse(text)
+  } catch {
+    return null
+  }
+}
```

```diff
     has(name) {
       if (!same.has(name)) {
-        const files = JSON.parse(read(listOf(name)) ?? 'null')
+        const files = parseJson(read(listOf(name)) ?? 'null')
         same.set(name, files?.every(([file, hash]) => hashOf(file) === hash) ?? false)
       }
       return same.get(name)
     },
```

```diff
 function write(file, text) {
-  const partial = `${file}.${process.pid}`
+  const partial = `${file}.${process.pid}.${threadId}.${randomBytes(4).toString('hex')}`
   fs.mkdirSync(path.dirname(file), { recursive: true })
-  fs.writeFileSync(partial, text)
-  fs.renameSync(partial, file)
+  try {
+    fs.writeFileSync(partial, text)
+    fs.renameSync(partial, file)
+  } catch (error) {
+    fs.rmSync(partial, { force: true })
+    throw error
+  }
 }
```

```diff
       const stored = find(entry)
-      if (stored !== null && mode !== 'verify') return deserialize(entry.store.unpack(stored))
+      if (stored !== null && mode !== 'verify') {
+        const parsed = parseJson(entry.store.unpack(stored))
+        if (parsed !== null) return deserialize(parsed)
+        return compileInto(entry, null, ...source)
+      }
       return compileInto(entry, stored, ...source)
```

(Where `deserialize` takes the already-parsed `{ code, map, inline }` object instead of re-parsing JSON.)

**Remediation brief**

- **Design intent:** The store is shared by concurrent workers across processes and threads on one machine. Every write must use a temp file unique to that single write call so concurrent writers never collide, and a corrupt file in the store must never brick `share` mode: `share` treats corrupt JSON as a cache miss and atomically overwrites it on recompile, while `verify` still compares the raw `stored` text against freshly compiled output and fails on any mismatch.
- **Full surface:** `apps/app/test/router/shared-transforms.js:13-16` (imports), `140-145` (`makeCompiler.has`), `172-177` (`write`), `186-193` (`deserialize`), and `303-306` (`process`). Add regression coverage in `apps/app/test/shared-transforms.test.ts`.
- **Must preserve:** Atomic rename semantics so readers never see partial writes; `PHON_JEST_STORE=verify` must still throw `/holds other code/` when a stored entry differs from fresh Babel output (do not bypass `compileInto`'s `stored !== text` comparison in `verify` mode); all 27 tests in `apps/app/test/shared-transforms.test.ts`.
- **Do not touch:** `openStore` 30-day pruning (A12, held); `withPresetKeys` (A10, held).
- **Proof:** `node docs/reviews/phon-192/repro/worker-threads-write.cjs` (fails on HEAD with 45+ `ENOENT` errors and corrupt JSON; must exit 0 after fix).

---

### 2. An unwritable store directory crashes Jest with uncaught `EACCES` instead of falling back to unshared compilation — MEDIUM

- **Location:** `apps/app/test/router/shared-transforms.js:149-162,172-177,232-238` and `apps/app/jest.config.js:14-23`
- **Attribution:** Introduced — `openStore()` and `write()` were added in `fdaa86e` (`phon#192 share compiled packages between the checkouts' router tests`) and enabled unconditionally whenever `!process.env.CI` in `apps/app/jest.config.js:15`.
- **Real-world trigger:** Running `pnpm test` or `pnpm --filter @phon/app test` in a sandboxed session or restricted environment where writes to `~/Library/Caches` (or `$XDG_CACHE_HOME`) are denied with `EACCES`/`EPERM`/`EROFS`. On `origin/main`, Jest writes only inside `<rootDir>/.jest-cache` and passes; on this branch, `openStore()` throws uncaught `EACCES` on the first installed package and fails the entire router test suite.

**Evidence** — `apps/app/test/router/shared-transforms.js:149-162,232-238`:

```js
function openStore(root, name) {
  const folder = path.join(root, name)
  const now = new Date()
  if (!fs.existsSync(folder)) {
    fs.mkdirSync(folder, { recursive: true })
    for (const other of fs.readdirSync(root)) {
      const old = path.join(root, other)
      const days = (now - (fs.statSync(old, { throwIfNoEntry: false })?.mtime ?? now)) / 86_400_000
      if (days > KEPT_DAYS) fs.rmSync(old, { recursive: true, force: true })
    }
  }
  fs.utimesSync(folder, now, now)
  return folder
}
```

```js
function makeStore(packagesRoot, appRoot) {
  if (configuresBabel(appRoot, options)) return null
  const paths = portable(packagesRoot, appRoot)
  const folder = openStore(root, toolchain(packagesRoot, appRoot, options, paths.pack))
  return { ...paths, folder, compiler: makeCompiler(packagesRoot, folder) }
}
```

**Failure mode** — When `root` (`~/Library/Caches/phon/jest-packages` or `$XDG_CACHE_HOME/phon/jest-packages`) cannot be written to (`0o555` or sandboxed `EPERM`/`EACCES`/`EROFS`), `openStore()` throws `EACCES: permission denied, mkdir '...'` (or `utimesSync` fails on a read-only existing store folder), aborting `transformer.process()` and failing Jest.

**Recommended fix** — Treat filesystem write-denial errors (`EACCES`, `EPERM`, `EROFS`, `ENOSPC`) in the optional cache store as a fallback to unshared compilation in `share` mode, ignore `utimesSync` write denial on an existing readable store so read-only stores can still be read or verified, and guard `write()` so a cache write failure does not break compilation or leave a stray partial file:

```diff
+const UNWRITABLE = new Set(['EACCES', 'EPERM', 'EROFS', 'ENOSPC'])
```

```diff
 function openStore(root, name) {
   const folder = path.join(root, name)
   const now = new Date()
   if (!fs.existsSync(folder)) {
     fs.mkdirSync(folder, { recursive: true })
     for (const other of fs.readdirSync(root)) {
       const old = path.join(root, other)
       const days = (now - (fs.statSync(old, { throwIfNoEntry: false })?.mtime ?? now)) / 86_400_000
       if (days > KEPT_DAYS) fs.rmSync(old, { recursive: true, force: true })
     }
   }
-  fs.utimesSync(folder, now, now)
+  try {
+    fs.utimesSync(folder, now, now)
+  } catch (error) {
+    if (!UNWRITABLE.has(error.code)) throw error
+  }
   return folder
 }
```

```diff
 function write(file, text) {
   const partial = `${file}.${process.pid}.${threadId}.${randomBytes(4).toString('hex')}`
-  fs.mkdirSync(path.dirname(file), { recursive: true })
   try {
+    fs.mkdirSync(path.dirname(file), { recursive: true })
     fs.writeFileSync(partial, text)
     fs.renameSync(partial, file)
+    return true
   } catch (error) {
     fs.rmSync(partial, { force: true })
+    if (UNWRITABLE.has(error.code)) return false
     throw error
   }
 }
```

```diff
     id() {
       look()
       if (id === null) {
         const text = JSON.stringify(loaded.sort().map((name) => [name, hashOf(name)]))
         id = sha(text)
-        if (read(listOf(id)) === null) write(listOf(id), text)
+        if (read(listOf(id)) === null && !write(listOf(id), text)) return null
       }
       return id
     },
```

```diff
   function makeStore(packagesRoot, appRoot) {
     if (configuresBabel(appRoot, options)) return null
     const paths = portable(packagesRoot, appRoot)
-    const folder = openStore(root, toolchain(packagesRoot, appRoot, options, paths.pack))
+    let folder
+    try {
+      folder = openStore(root, toolchain(packagesRoot, appRoot, options, paths.pack))
+    } catch (error) {
+      if (mode !== 'verify' && UNWRITABLE.has(error.code)) return null
+      throw error
+    }
     return { ...paths, folder, compiler: makeCompiler(packagesRoot, folder) }
   }
```

```diff
-    if (stored === null && !store.compiler.edited()) write(file, `${store.compiler.id()}\n${text}`)
+    if (stored === null && !store.compiler.edited()) {
+      const compilerId = store.compiler.id()
+      if (compilerId !== null) write(file, `${compilerId}\n${text}`)
+    }
```

**Remediation brief**

- **Design intent:** The shared store is an acceleration cache outside the checkout. If the host environment denies writes to the cache directory (`EACCES`, `EPERM`, `EROFS`, `ENOSPC`), `share` mode must degrade cleanly to running `base.process` directly rather than breaking `pnpm test`. If a store directory already exists and is readable but read-only, reads and `PHON_JEST_STORE=verify` still work without failing on `utimesSync` or write-back. If `compilers/<id>.json` fails to write, `id()` returns `null` so `compileInto` does not write a dangling entry pointing to a missing compiler list.
- **Full surface:** `apps/app/test/router/shared-transforms.js:128-137` (`makeCompiler.id`), `149-162` (`openStore`), `172-177` (`write`), `232-238` (`makeStore`), and `274` (`compileInto`). Add a regression test in `apps/app/test/shared-transforms.test.ts`.
- **Must preserve:** Unexpected I/O errors (anything outside `UNWRITABLE`) still surface; in `verify` mode, unreadable/uncreatable store roots still fail rather than silently skipping verification; all 27 tests in `apps/app/test/shared-transforms.test.ts`.
- **Do not touch:** `apps/app/jest.config.js:15` (`if (process.env.CI) return preset.transform`, A12 held).
- **Proof:** `node docs/reviews/phon-192/repro/readonly-store.cjs` (fails on HEAD with `EACCES: permission denied, mkdir ...`; must exit 0 after fix).

---

### 3. `configuresBabel()` misses `options.extends` and local `options.plugins`/`options.presets`, serving stale compiled code after a Babel config change — MEDIUM (capped)

- **Location:** `apps/app/test/router/shared-transforms.js:60-68,232-238`
- **Attribution:** Introduced — `configuresBabel()` was added in `5c69174` (`phon#192 pre-PR review 1 finding 1: an entry was used without a look at the compiler that made it`).
- **Real-world trigger:** `MEDIUM, capped` — Phon's current `apps/app/jest.config.js` with `jest-expo@58.0.16` sets `options.extends` only when a Babel config file exists directly in `apps/app` (which `configuresBabel` already detects via `fs.readdirSync`) and sets `options.presets` only to `expo/internal/babel-preset.js` inside `node_modules/.pnpm/`. However, `jest-expo/src/resolveBabelOptions.js:67` explicitly passes `extends` in Babel options, and any future `jest.config.js` or `jest-expo` change that points `options.extends` to a non-ancestor path (such as `apps/app/config/babel.json`) or adds a local plugin/preset outside `node_modules/.pnpm/` silently serves stale compiled code across checkouts. Upgrade to HIGH if `cd apps/app && node -e "console.log(require('jest-expo/jest-preset').transform)"` ever shows `extends` outside `appRoot`'s ancestors or a non-`.pnpm` plugin/preset.

**Evidence** — `apps/app/test/router/shared-transforms.js:60-68,113-124`:

```js
function configuresBabel(appRoot, options) {
  if (typeof options.configFile === 'string') return true
  for (let folder = appRoot; ; folder = path.dirname(folder)) {
    if (fs.readdirSync(folder).some((name) => BABEL_FILE.test(name))) return true
    if (BABEL_FIELD.test(read(path.join(folder, 'package.json')) ?? '')) return true
    if (folder === path.dirname(folder)) return false
  }
}
```

```js
  function look() {
    for (const file of Object.keys(require.cache)) {
      if (seen.has(file)) continue
      seen.add(file)
      if (!file.startsWith(packagesRoot + PACKAGES)) continue
```

**Failure mode** — Checkout 1 compiles a package with `options.extends` pointing to `<appRoot>/config/custom-babel.json` (or with a local plugin path in `options.plugins`). `configuresBabel` returns `false`, `toolchain()` hashes only the packed path string (identical in both checkouts), and `makeCompiler.look()` skips the local plugin because it is outside `packagesRoot + '/node_modules/.pnpm/'`. When checkout 2 changes that plugin from `"V1"` to `"V2"`, `share` mode hits checkout 1's entry and silently returns `"V1"`.

**Recommended fix** — Treat `options.extends` and any non-string or path-based `options.plugins`/`options.presets` entry outside `packagesRoot + PACKAGES` as checkout-configured Babel so the store opts out instead of serving stale output:

```diff
-function configuresBabel(appRoot, options) {
-  if (typeof options.configFile === 'string') return true
+function hasLocalPlugin(packagesRoot, list) {
+  if (!Array.isArray(list)) return false
+  return list.some((entry) => {
+    const target = Array.isArray(entry) ? entry[0] : entry
+    if (typeof target !== 'string') return true
+    if (path.isAbsolute(target) || target.startsWith('.')) {
+      return !target.startsWith(packagesRoot + PACKAGES)
+    }
+    return false
+  })
+}
+
+function configuresBabel(packagesRoot, appRoot, options) {
+  if (typeof options.configFile === 'string' || typeof options.extends === 'string') return true
+  if (hasLocalPlugin(packagesRoot, options.plugins) || hasLocalPlugin(packagesRoot, options.presets)) return true
   for (let folder = appRoot; ; folder = path.dirname(folder)) {
     if (fs.readdirSync(folder).some((name) => BABEL_FILE.test(name))) return true
     if (BABEL_FIELD.test(read(path.join(folder, 'package.json')) ?? '')) return true
     if (folder === path.dirname(folder)) return false
   }
 }
```

And pass `packagesRoot` into `configuresBabel(packagesRoot, appRoot, options)` in `makeStore`.

**Remediation brief**

- **Design intent:** The store may share compiled packages only when every Babel configuration, preset, and plugin is either pinned by `node_modules/.pnpm/lock.yaml` + `makeCompiler` or checked by `configuresBabel`. `options.extends`, function/object plugins or presets (which `JSON.stringify` drops), and local file-path plugins/presets outside `node_modules/.pnpm/` are not tracked by `makeCompiler`, so `configuresBabel` must opt out just as it already does for `options.configFile`.
- **Full surface:** `apps/app/test/router/shared-transforms.js:60-68` (`configuresBabel`) and `233` (`makeStore`). Add regression cases to `apps/app/test/shared-transforms.test.ts`.
- **Must preserve:** Real `jest-expo` options pass `presets: ['<packagesRoot>/node_modules/.pnpm/expo@.../node_modules/expo/internal/babel-preset.js']`, which starts with `packagesRoot + PACKAGES` and must continue to share; bare package specifiers like `{ presets: ['other'] }` in `apps/app/test/shared-transforms.test.ts:125` must still work as before; all 27 tests in `apps/app/test/shared-transforms.test.ts` and real two-checkout sharing (A7).
- **Do not touch:** `BABEL_FILE` and `BABEL_FIELD` ancestor walk in `configuresBabel` (already tested for `.babelrc`, `babel.config.js`, `.browserslistrc`, and `package.json`).
- **Proof:** `node docs/reviews/phon-192/repro/babel-extends-plugins.cjs` (fails on HEAD because checkout 2 receives stale `"V1"` output; must exit 0 after fix).

---

### 4. `portable()` misses `options.root` and `options.babelrcRoots` without a trailing slash, breaking cross-checkout sharing when Jest runs from the repo root — LOW

- **Location:** `apps/app/test/router/shared-transforms.js:44-53,71-86`
- **Attribution:** Introduced — `portable()` and `toolchain()` were added in `fdaa86e` (`phon#192 share compiled packages between the checkouts' router tests`).
- **Real-world trigger:** Invoking Jest from the repository root (e.g. `./apps/app/node_modules/.bin/jest --config apps/app/jest.config.js ...` or an editor Jest runner whose working directory is the workspace root). `jest-expo/jest-preset.js:77` calls `resolveBabelOptions(process.cwd())`, setting `options.root` and `options.babelrcRoots` to the repo root (`packagesRoot`) with no trailing slash. Because `portable()` only matches `${appRoot}/` and `${packagesRoot}/`, `toolchain()` hashes the checkout's absolute path and creates an unshared store directory per checkout (observed directly: a real root-cwd Jest run took 58 s cold and created a new store folder alongside the warm one). Capped at LOW because `pnpm test` runs from `apps/app` (where `options.root` is `<packagesRoot>/apps/app`, which happens to match `${packagesRoot}/`) and the failure is a cache miss rather than wrong output.

**Evidence** — `apps/app/test/router/shared-transforms.js:44-53,71-86`:

```js
function portable(packagesRoot, appRoot) {
  const marks = [
    ['@@phon-app@@/', `${appRoot}/`],
    ['@@phon-packages@@/', `${packagesRoot}/`],
  ].sort((a, b) => b[1].length - a[1].length)
  return {
    pack: (text) => marks.reduce((all, [mark, folder]) => all.replaceAll(folder, mark), text),
    unpack: (text) => marks.reduce((all, [mark, folder]) => all.replaceAll(mark, folder), text),
  }
}
```

**Failure mode** — With `options = { root: '<checkout>', babelrcRoots: '<checkout>' }`, `pack(JSON.stringify(options))` leaves `<checkout>` intact. Checkout 1 and Checkout 2 hash different `toolchain` directories and compile every package from scratch.

**Recommended fix** — Match `appRoot` and `packagesRoot` with a boundary lookahead `(?=[/"]|$)` (escaping regex metacharacters, since worktree paths like `~/.t3/...` contain `.`) instead of requiring a trailing `/`, while keeping sibling prefixes like `/tmp/one-two` untouched:

```diff
+const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
+
 function portable(packagesRoot, appRoot) {
   const marks = [
-    ['@@phon-app@@/', `${appRoot}/`],
-    ['@@phon-packages@@/', `${packagesRoot}/`],
+    ['@@phon-app@@', appRoot],
+    ['@@phon-packages@@', packagesRoot],
   ].sort((a, b) => b[1].length - a[1].length)
+  const packed = marks.map(([mark, folder]) => [mark, new RegExp(`${escapeRegExp(folder)}(?=[/"]|$)`, 'g')])
   return {
-    pack: (text) => marks.reduce((all, [mark, folder]) => all.replaceAll(folder, mark), text),
+    pack: (text) => packed.reduce((all, [mark, pattern]) => all.replace(pattern, mark), text),
     unpack: (text) => marks.reduce((all, [mark, folder]) => all.replaceAll(mark, folder), text),
   }
 }
```

**Remediation brief**

- **Design intent:** `portable()` must normalize checkout roots both when they appear as path prefixes (`<root>/...`) and when they appear as exact directory values in serialized JSON (`"root":"<root>"`), without matching sibling directory names that merely share a string prefix (e.g. `/tmp/one` must never match `/tmp/one-two/foo`).
- **Full surface:** `apps/app/test/router/shared-transforms.js:44-53` (`portable`). Callers at lines 77 (`toolchain`), 253 (`entryOf`), 271 (`compileInto`), and 304 (`process`) all use `pack`/`unpack` and continue to work unchanged (`${cwd}/` becomes `@@phon-app@@/` or `@@phon-packages@@/`). Add a regression test in `apps/app/test/shared-transforms.test.ts` (including a sibling-prefix non-collision check and a dot-containing path).
- **Must preserve:** Longest-first replacement order (`appRoot` before `packagesRoot`); non-collision with sibling paths sharing a prefix; byte-identical round-trip across two checkouts (`apps/app/test/shared-transforms.test.ts` and A7). Note that changing the mark string from `@@phon-app@@/` to `@@phon-app@@` leaves packed `<root>/foo` identical (`@@phon-app@@/foo`) and only changes exact-directory matches (`"root":"@@phon-app@@"`), and `toolchain()` already hashes `__filename` so a new store bucket opens cleanly.
- **Do not touch:** `entryOf` key inputs (`filename.slice(at)`, `source`, `store.pack(\`${cwd}/\`)`, `callers`).
- **Proof:** `node docs/reviews/phon-192/repro/root-cwd-portable.cjs` (fails on HEAD with 2 compiles across 2 store folders; must exit 0 after fix).

---

### 5. `shareTransforms()` leaves `base.processAsync` unwrapped, bypassing the store and `verify` on async transform calls — LOW

- **Location:** `apps/app/test/router/shared-transforms.js:277-308`
- **Attribution:** Introduced — `shareTransforms()` spread `...base` without wrapping `processAsync` in `fdaa86e` (`phon#192 share compiled packages between the checkouts' router tests`) and added `getCacheKeyAsync` verification in `31801aa` (`phon#192 pre-PR review 1 finding 3: verify compared nothing in a checkout with a warm Jest cache`).
- **Real-world trigger:** Any Jest call to `ScriptTransformer.transformAsync` / `transformSourceAsync` (which executes `const process = transformer.processAsync ?? transformer.process`). Capped at LOW because Jest 30's `jest-runtime` checks `canTransformSync` first and uses sync `process` for `babel-jest`, and `apps/app`'s router suite runs in CommonJS mode without `--experimental-vm-modules`.

**Evidence** — `apps/app/test/router/shared-transforms.js:290-308`:

```js
  return {
    ...base,
    getCacheKey(...source) {
      verify(...source)
      return base.getCacheKey(...source)
    },
    async getCacheKeyAsync(...source) {
      verify(...source)
      return base.getCacheKeyAsync(...source)
    },
    process(...source) {
      const entry = entryOf(...source)
      if (entry === null) return base.process(...source)
      if (verified?.file === entry.file) return verified.result
      const stored = find(entry)
      if (stored !== null && mode !== 'verify') return deserialize(entry.store.unpack(stored))
      return compileInto(entry, stored, ...source)
    },
  }
```

**Failure mode** — `require(babelJest).default.createTransformer(options)` exports `processAsync`, which `...base` copies verbatim onto the returned transformer. Calling `processAsync` in checkout 2 bypasses the shared store and runs `base.processAsync` every time; calling `processAsync` directly in `verify` mode silently passes even on a spoiled store entry; calling `getCacheKeyAsync` followed by `processAsync` in `verify` mode compiles twice (once synchronously in `verify()`, then again in `base.processAsync`).

**Recommended fix** — Wrap `processAsync` whenever `typeof base.processAsync === 'function'`, and use an async verify path in `getCacheKeyAsync`:

```diff
+  function saveOrCheck({ store, file }, stored, result, filename) {
+    const text = store.pack(serialize(result))
+    if (stored !== null && stored !== text) {
+      throw new Error(`The shared Jest store holds other code for ${filename}: ${file}`)
+    }
+    if (stored === null && !store.compiler.edited()) {
+      const compilerId = store.compiler.id()
+      if (compilerId !== null) write(file, `${compilerId}\n${text}`)
+    }
+    return result
+  }
+
   function compileInto(entry, stored, ...source) {
-    const result = base.process(...source)
-    const text = store.pack(serialize(result))
-    if (stored !== null && stored !== text) {
-      throw new Error(`The shared Jest store holds other code for ${source[1]}: ${file}`)
-    }
-    if (stored === null && !store.compiler.edited()) write(file, `${store.compiler.id()}\n${text}`)
-    return result
+    return saveOrCheck(entry, stored, base.process(...source), source[1])
+  }
+
+  async function compileIntoAsync(entry, stored, ...source) {
+    const result = await (base.processAsync ?? base.process)(...source)
+    return saveOrCheck(entry, stored, result, source[1])
   }
```

```diff
+  async function verifyAsync(...source) {
+    if (mode !== 'verify') return
+    const entry = entryOf(...source)
+    if (entry === null) return
+    verified = { file: entry.file, result: await compileIntoAsync(entry, find(entry), ...source) }
+  }
```

```diff
     async getCacheKeyAsync(...source) {
-      verify(...source)
+      await verifyAsync(...source)
       return base.getCacheKeyAsync(...source)
     },
```

```diff
+    ...(typeof base.processAsync === 'function'
+      ? {
+          async processAsync(...source) {
+            const entry = entryOf(...source)
+            if (entry === null) return base.processAsync(...source)
+            if (verified?.file === entry.file) return verified.result
+            const stored = find(entry)
+            if (stored !== null && mode !== 'verify') {
+              const parsed = parseJson(entry.store.unpack(stored))
+              if (parsed !== null) return deserialize(parsed)
+              return compileIntoAsync(entry, null, ...source)
+            }
+            return compileIntoAsync(entry, stored, ...source)
+          },
+        }
+      : {}),
```

**Remediation brief**

- **Design intent:** `shareTransforms` already exposes both `getCacheKey` and `getCacheKeyAsync` to match `babel-jest`'s full Jest transformer interface; `processAsync` must go through the same store lookup, `verify` check, and `verified` reuse as `process` whenever `base` provides `processAsync`, while omitting `processAsync` when a sync-only `base` has none.
- **Full surface:** `apps/app/test/router/shared-transforms.js:270-308` (`compileInto`, `verify`, `getCacheKeyAsync`, `process`, and `processAsync`). Add async tests in `apps/app/test/shared-transforms.test.ts`.
- **Must preserve:** Sync-only transformers (like the `babel` double in `apps/app/test/shared-transforms.test.ts`) must still work without `processAsync`; `getCacheKey` / `getCacheKeyAsync` cache key equality under `withPresetKeys` (`apps/app/test/shared-transforms.test.ts:288-311`).
- **Do not touch:** `withPresetKeys` (already wraps both `getCacheKey` and `getCacheKeyAsync`; A10 held).
- **Proof:** `node docs/reviews/phon-192/repro/process-async.cjs` (fails on HEAD because `processAsync` bypasses the store and ignores a spoiled entry in `verify` mode; must exit 0 after fix).

---

### 6. `serialize()` strips inline `//# sourceMappingURL=...` even when `result.map` is absent, crashing or corrupting `deserialize()` — LOW

- **Location:** `apps/app/test/router/shared-transforms.js:176-193`
- **Attribution:** Introduced — `serialize()` and `deserialize()` were added in `fdaa86e` (`phon#192 share compiled packages between the checkouts' router tests`).
- **Real-world trigger:** Any transformer return value where `code` already ends with an inline base64 source map while `map` is `undefined` or `null` (for example, `babel-jest`'s fallback `return { code: sourceText }` when `transformSync` returns `null`, or a transformer configured without a separate `map` object). Capped at LOW because real `babel-jest` in `apps/app` hardcodes `sourceMaps: 'both'` and throws in `assertLoadedBabelConfig` before `transformSync` if Babel ignores a file (A8, held).

**Evidence** — `apps/app/test/router/shared-transforms.js:176-193`:

```js
/** `result` as text, without the copy of its source map that Babel puts at the end of the code. */
function serialize({ code, map }) {
  const inline = INLINE_MAP.test(code)
  return JSON.stringify({ code: inline ? code.replace(INLINE_MAP, '') : code, map, inline })
}

function deserialize(text) {
  const { code, map, inline } = JSON.parse(text)
  if (!inline) return { code, map }
  const encoded = Buffer.from(JSON.stringify(map)).toString('base64')
  return {
    code: `${code}//# sourceMappingURL=data:application/json;charset=utf-8;base64,${encoded}`,
    map,
  }
}
```

**Failure mode** — When `result = { code: 'const a = 1;\n//# sourceMappingURL=data:application/json;charset=utf-8;base64,eyJ2ZXJzaW9uIjozfQ==' }` (`map: undefined`), `serialize` sets `inline: true` and strips the comment; on cache hit, `deserialize` runs `Buffer.from(JSON.stringify(undefined))` and throws `TypeError [ERR_INVALID_ARG_TYPE]`. When `map: null`, `deserialize` silently replaces the original inline source map with `base64("null")` (`bnVsbA==`), and `verify` mode passes because it compares packed `stored` vs `text` rather than the deserialized output.

**Recommended fix** — Only strip and reconstruct the inline source map when `map != null` (so the inline comment stays verbatim in `code` when there is no separate `map` object):

```diff
 function serialize({ code, map }) {
-  const inline = INLINE_MAP.test(code)
+  const inline = map != null && INLINE_MAP.test(code)
   return JSON.stringify({ code: inline ? code.replace(INLINE_MAP, '') : code, map, inline })
 }
```

**Remediation brief**

- **Design intent:** `serialize` removes Babel's duplicate inline base64 source map solely because `map` holds the exact same map object and `deserialize` can re-encode `map` after `unpack` rewrites checkout paths. When `map` is `null` or `undefined`, there is no separate `map` object to re-encode, so `code` must be stored as-is with `inline: false`.
- **Full surface:** `apps/app/test/router/shared-transforms.js:176-184` (`serialize`), plus `186-193` (`deserialize` if updated alongside Finding 1). Add a regression test in `apps/app/test/shared-transforms.test.ts`.
- **Must preserve:** Deduplication of Babel's inline source map when `map` is present (`sourceMaps: 'both'`); path unpacking inside reconstructed inline source maps across checkouts (`apps/app/test/shared-transforms.test.ts:105-112` and A7).
- **Do not touch:** `INLINE_MAP` pattern for real `babel-jest` output (verified byte-identical across 15 real Phon packages in A7).
- **Proof:** `node docs/reviews/phon-192/repro/serialize-inline-map.cjs` (fails on HEAD with `TypeError [ERR_INVALID_ARG_TYPE]` for `map: undefined` and corrupts `map: null` to `base64("null")`; must exit 0 after fix).

## Reviewed and Dismissed

- held: A7 — Real two-checkout compilation of 15 actual Phon package files (including worklet files in `react-native-reanimated` and `@kesha-antonov/react-native-chat`, plus `expo-router`, `@sentry/react-native`, `expo-constants`, and `@expo/ui`) shared one store folder, hit the store on every file in checkout 2, produced byte-identical `code` and `map` to fresh Babel, and passed `PHON_JEST_STORE=verify`.
- held: A8 — Real `babel-jest` overrides `sourceMaps: 'both'` after spreading options, and `babel-preset-expo` on `jest-expo`'s `ios` platform did not change output when `BROWSERSLIST_CONFIG` was edited.
- held: A9 — `PHON_JEST_STORE=verify` combined with `jest --no-cache` (`config.cache: false`) leaves the store alone, matching both the ticket and `shared-transforms.js`'s documented contract.
- held: A10 — Real `jest-config` (`readConfig`) + `@jest/transform` (`createScriptTransformer`) produced identical `_getCacheKey` and `_getCacheKeyAsync` values between `CI=1` (preset alone) and local `share`, `off`, and `verify` modes for app `.ts`, instrumented `.ts`, package `.js`, and asset `.png` files.
- held: A11 — Real Jest `--coverage` (`readConfig({ coverage: true })`) with both `babel` and `v8` coverage providers passed `collectCoverage: true` into `transformOptions` on `.pnpm` packages, so `entryOf()` returned `null` and neither read nor wrote the store.
- held: A12 — `openStore` retained a toolchain directory aged 30 days minus 1 s and pruned older ones; `if (process.env.CI)` in `apps/app/jest.config.js:15` matches the repo's existing convention in `vitest.config.mjs:10`.
- cleared: `apps/app/test/router/shared-transforms.js:44-53`, a literal `@@phon-app@@/` or `@@phon-packages@@/` string inside an installed package would be rewritten by `unpack` while `verify` passes, but no installed package contains those sentinel tokens (manufactured input).
- cleared: `apps/app/jest.config.js:24-40`, `.mts`/`.mjs` files with no matching Jest transformer hash `configString` directly inside `@jest/transform` without calling `withPresetKeys`, but `apps/app` and `packages/` contain zero `.mts`/`.cts`/`.mjs`/`.cjs` files and `lucide-react-native` maps to `.js`.

## Verdict

Not ready to merge as-is: 6 proven breaks — 0 CRITICAL, 0 HIGH, 3 MEDIUM, 3 LOW.

- **Merge blockers (MEDIUM):** Findings 1, 2, and 3 must be fixed before merging.
- **Follow-ups (LOW):** Findings 4, 5, and 6 can be fixed in the same remediation pass or tracked as follow-ups.

## Remediation: 2026-12-29

| Finding       | Commit                                                                                                             | Proof                                                                                   | Comments added | Verify verdict               |
| ------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- | -------------- | ---------------------------- |
| 1 (MEDIUM)    | `d005e54` phon#192 pre-PR review 3 finding 1: threads wrote to one name, and a damaged file failed every later run | red to green: `node docs/reviews/phon-192/repro/worker-threads-write.cjs`, and 3 tests  | 1              | fixed                        |
| 2 (MEDIUM)    | `74fcf2e` phon#192 pre-PR review 3 finding 2: a cache folder that cannot be written to failed the whole suite      | red to green: `node docs/reviews/phon-192/repro/readonly-store.cjs`, and 10 tests       | 5              | fixed                        |
| 3 (MEDIUM)    | `1801ccf` phon#192 pre-PR review 3 finding 3: Babel options that lead to local code did not stop the sharing       | red to green: `node docs/reviews/phon-192/repro/babel-extends-plugins.cjs`, and 5 tests | 1              | fixed                        |
| 4, 5, 6 (LOW) | not fixed                                                                                                          |                                                                                         |                | deferred, for the end report |

## Approach decisions

- The store takes only the Babel options that the Expo preset has today, with presets from installed packages only, and shares nothing for any other option (finding 3). A list of the options that can lead to local code would miss the next one. So a bare name such as `presets: ['other']`, which nothing here uses, no longer shares either.
- An error counts as "this folder cannot be used" only for `EACCES`, `EPERM`, `EROFS` and `ENOSPC` (finding 2). Under `verify` the same error fails the run, since nothing would be compared.
- `verify` still fails on a damaged entry, and an ordinary run compiles the file again and mends it (finding 1).
