# Pre-PR review: phon#213 Bundle only the icons the app uses (adversarial)

**Branch:** `phon-213-icon-imports` vs `origin/main` (merge-base `391c6166ad304defa50d445da83c46770bc43de8`, Merge pull request #210 from nick-vogel/phon-207-channel-list-together)
**Reviewed at:** HEAD `02d710a02ebe334eec01d263a4f15ac2128bfc73` (phon#213 Merge main), clean worktree, 10 files total, +165 / −30
**Reviewed against:** [phon#213](https://github.com/nick-vogel/phon/issues/213), `AGENTS.md`, and `.claude/rules/` (`public-repository.md`, `testing.md`, `waiting.md`)
**Date:** 2026-12-30
**Reviewer:** Gemini Neon (high), adversarial pass

## What was verified and how

The working surface covers 6 UI files (`apps/app/app/channels/[channelId].tsx`, `apps/app/app/index.tsx`, `apps/app/app/quiet-hours.tsx`, `apps/app/src/chat-composer.tsx`, `apps/app/src/gif-picker.tsx`, `apps/app/src/ui/list-row.tsx`), `apps/app/jest.config.js`, and `biome.json`, plus 2 prior review files under `docs/reviews/phon-213/` that contribute only to the diff totals. All probes ran against the installed Biome 2.6.7, TypeScript, Jest, and Expo/Metro toolchains in scratch trees without modifying the working tree.

| Check                                                   | Method                                                                                                                                                                                                                    | Result                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Setup, lint, typecheck and tests                        | `pnpm lint`, `pnpm -r typecheck`, and `pnpm --filter @phon/app test` on unmodified HEAD                                                                                                                                   | Passed: 560 files linted (0 errors, 1 pre-existing warning in `docs/reviews/phon-192/repro/process-async.cjs`), all 3 workspace packages typechecked, 384/384 `node --test` tests passed, 28/28 Jest router suites (241/241 tests) passed.                                                                                                                                                   |
| Setup, public repository check                          | `pnpm check:private` and `pnpm check:private --range origin/main..HEAD`                                                                                                                                                   | Passed.                                                                                                                                                                                                                                                                                                                                                                                      |
| Setup, diff and dependency surface                      | Checked `git diff` non-import lines, `package.json`/`pnpm-lock.yaml` diff, `git grep lucide`, and `apps/app/node_modules` dependency scan                                                                                 | Passed: only import statements changed in the 6 UI files, zero dependency changes, no other workspace file or dependency imports `lucide-react-native` at runtime.                                                                                                                                                                                                                           |
| 1. iOS and Android production bundles                   | `expo export --platform ios --platform android --no-bytecode --source-maps --clear` and source-map/bundle inspection for all 21 icons                                                                                     | Held: both iOS (2,924 modules) and Android (2,970 modules) contain exactly 35 `lucide-react-native` modules (the 21 used icon `.mjs` files plus 14 shared runtime helpers), 21/21 used icon keys present, and 0 barrel or unused icon modules.                                                                                                                                               |
| 2. Icon identity and data equivalence                   | Verified all 24 icon imports (21 unique slugs) against `lucide-react-native` root CJS and ESM re-exports and compared ESM vs CJS `__iconData`                                                                             | Held: 0 mismatches across all 24 imports; every single-file import resolves to the exact module and identical `__iconData` that the `$BASE` root export re-exported.                                                                                                                                                                                                                         |
| 3. Barrel subpath bypasses (`icons/index`, `dist/*`)    | `node docs/reviews/phon-213/repro/check-subpath-barrels.mjs` testing `biome check`, `tsc`, Jest, and `expo export` on `lucide-react-native/icons/index` and `lucide-react-native/dist/esm/lucide-react-native.mjs`        | Broke (LOW): both subpaths pass `biome check` (exit 0, 0 diagnostics), pass `tsc` in a `.js` helper, and pull 2,113 `lucide-react-native` modules into the iOS bundle; `lucide-react-native/icons/index` also passes Jest router tests via `apps/app/jest.config.js`.                                                                                                                        |
| 4. Empty root import and re-export bypasses             | `node docs/reviews/phon-213/repro/check-empty-root-reexport.mjs` testing `export {} from 'lucide-react-native'` and `import {} from 'lucide-react-native'` against `biome check`, `tsc`, Expo Babel, and `expo export`    | Broke (LOW): both forms pass `biome check` (exit 0; `export {}` emits 0 diagnostics, `import {}` emits only a warning) and `tsc` (exit 0), emit `require("lucide-react-native")` for iOS and Android, and pull 2,113 `lucide-react-native` modules into the bundle.                                                                                                                          |
| 5. Non-empty root and `/icons` runtime forms            | Matrix of 22 import/re-export/require/dynamic-import forms against Biome 2.6.7, plus `tsc` and Expo Babel on value-syntax `import { LucideIcon }`                                                                         | Held: every non-empty root runtime import (icons, `Icon`, `createLucideIcon`, `LucideProvider`, `useLucideContext`, default, namespace, side-effect, `export *`, `export { House }`, `require`, dynamic `import()`) and every `lucide-react-native/icons` form failed `noRestrictedImports` with exit 1; value-syntax `import { LucideIcon }` failed `tsc` (`TS1484`) and Babel stripped it. |
| 6. Type-only root imports and recommended `style` rules | Verified all 5 exported types from `lucide-react-native.d.ts`, inline `import('lucide-react-native').LucideIcon`, and compared Biome recommended `style` rules (`useTemplate`, `useNodejsImportProtocol`) against `$BASE` | Held: all 5 exported types and inline type imports pass `biome check`; recommended `style` rules fire identically to `$BASE`.                                                                                                                                                                                                                                                                |
| 7. Jest `moduleNameMapper` edge cases                   | Checked mapped paths for valid icons, missing icons, `.js`/`.mjs` suffixes, empty subpath, and removed root mapper                                                                                                        | Held: valid icon subpaths resolve to `dist/cjs/icons/<slug>.js`; missing/suffixed/empty paths fail resolution; removed root mapper makes Jest fail fast on runtime root imports.                                                                                                                                                                                                             |
| 8. Jest under `CI=true` and `--no-cache`                | `CI=true pnpm exec jest --no-cache test/router/channel-composer.test.tsx test/router/admin-lists.test.tsx` in a scratch tree                                                                                              | Held: 2/2 suites (31/31 tests) passed without `shared-transforms.js` or cached transforms.                                                                                                                                                                                                                                                                                                   |
| 9. Concurrency on changed units                         | Inspected `biome.json`, the 6 UI `.tsx` diffs, and `apps/app/jest.config.js` `transformIgnorePatterns`                                                                                                                    | Cleared: `biome.json` is static read-only config, the UI diffs alter only synchronous ES imports, and `lucide-react-native/dist/cjs/icons/*.js` sits under `node_modules/` matched by `transformIgnorePatterns` so `shared-transforms.js` never transforms it.                                                                                                                               |
| 10. Contract with `node --test` callers                 | `git grep` across `apps/app/test/*.test.ts` for the 6 modified UI files and `lucide-react-native`                                                                                                                         | Cleared: no `apps/app/test/*.test.ts` file imports any of the 6 modified UI files or `lucide-react-native`.                                                                                                                                                                                                                                                                                  |

**Overall:** The app bundles only the 21 used icons on both iOS and Android, every icon matches its `$BASE` root export identically, and all lint, typecheck, node, and Jest router suites pass. Two low-severity edge-case gaps exist in the new `biome.json` import guard (plus `apps/app/jest.config.js`'s mapper for `lucide-react-native/icons/index`), where barrel subpaths and empty root imports/re-exports exit 0 under `pnpm lint` and can pull all 2,113 `lucide-react-native` modules back into the bundle. Neither defect affects shipped code on this branch, so both are follow-ups rather than merge blockers.

## Confirmed Issues

### 1. Barrel subpaths (`lucide-react-native/icons/index` and `lucide-react-native/dist/*`) bypass the lint rule and re-bundle all 2,113 modules — LOW

- **Location:** `biome.json:27-38` and `apps/app/jest.config.js:50-51`
- **Attribution:** Introduced by this branch (`git show 391c6166ad304defa50d445da83c46770bc43de8:biome.json` has no `noRestrictedImports` entry; `git show 391c6166ad304defa50d445da83c46770bc43de8:apps/app/jest.config.js` mapped only `^lucide-react-native$`; `git log --oneline --reverse -S'noRestrictedImports' 391c6166ad304defa50d445da83c46770bc43de8..HEAD` points to `4c8c56233e4d460281e42a0638e86370270bbcbc` `phon#213 Import each icon from its own file`).
- **Real-world trigger:** A developer or editor auto-import imports an icon from `lucide-react-native/icons/index` (which matches `lucide-react-native`'s `"./icons/*"` export to `./dist/esm/icons/index.mjs`) or `lucide-react-native/dist/esm/lucide-react-native.mjs`. Rated LOW because `apps/app/app/` and `apps/app/src/` currently contain only `.ts`/`.tsx` files, where `tsc --noEmit` catches both (`TS7016` and `TS2307`); only a `.js`/`.jsx` file (permitted by `expo/tsconfig.base` without typechecking) or a suppressed TS diagnostic slips past `pnpm typecheck`, and no current file on the branch uses either path.

**Evidence** — `biome.json:26-38` and `apps/app/jest.config.js:50-51`:

```json
            "paths": {
              "lucide-react-native": {
                "allowImportNames": [
                  "IconNode",
                  "LucideIcon",
                  "LucideIconData",
                  "LucideIconNode",
                  "LucideProps"
                ],
                "message": "The package's root loads every icon it has. Import one icon from its own file: import House from 'lucide-react-native/icons/house'. Only types come from the root."
              },
              "lucide-react-native/icons": "This loads every icon the package has. Import one icon from its own file: import House from 'lucide-react-native/icons/house'."
            }
```
```js
    '^lucide-react-native/icons/(.*)$':
      '<rootDir>/node_modules/lucide-react-native/dist/cjs/icons/$1.js',
```

**Failure mode** — `import { Search } from 'lucide-react-native/icons/index'` (or `lucide-react-native/dist/esm/lucide-react-native.mjs`) does not match either exact key in `biome.json`'s `paths`, so `biome check` exits 0 with zero diagnostics. `lucide-react-native/package.json`'s `"./icons/*"` export resolves `lucide-react-native/icons/index` to `dist/esm/icons/index.mjs` (2,099 re-exports), Metro resolves `lucide-react-native/dist/esm/lucide-react-native.mjs` via file fallback, and `apps/app/jest.config.js` maps `lucide-react-native/icons/index` to `dist/cjs/icons/index.js`. Executed proof via `node docs/reviews/phon-213/repro/check-subpath-barrels.mjs`:

- `lucide-react-native/icons/index`: `biome=0 tsc=0 expo=0 jest=passed ios_lucide_modules=2113`
- `lucide-react-native/dist/esm/lucide-react-native.mjs`: `biome=0 tsc=0 expo=0 jest=skipped ios_lucide_modules=2113`

**Recommended fix** — Restrict all `lucide-react-native` subpaths outside single icon files via `patterns` in `biome.json`, and exclude `index` in `apps/app/jest.config.js`:

```diff
--- a/biome.json
+++ b/biome.json
@@ -34,7 +34,18 @@
                 ],
                 "message": "The package's root loads every icon it has. Import one icon from its own file: import House from 'lucide-react-native/icons/house'. Only types come from the root."
               },
               "lucide-react-native/icons": "This loads every icon the package has. Import one icon from its own file: import House from 'lucide-react-native/icons/house'."
-            }
+            },
+            "patterns": [
+              {
+                "group": [
+                  "lucide-react-native/**",
+                  "!lucide-react-native/icons/*",
+                  "lucide-react-native/icons/",
+                  "lucide-react-native/icons/index*"
+                ],
+                "message": "This loads every icon the package has. Import one icon from its own file: import House from 'lucide-react-native/icons/house'."
+              }
+            ]
           }
         }
       }
--- a/apps/app/jest.config.js
+++ b/apps/app/jest.config.js
@@ -47,7 +47,7 @@
     // lucide-react-native 1.77's `exports` sends the `react-native` condition to an ES module
     // build (`.mjs`), which the preset's transform (`.js`, `.jsx`, `.ts`, `.tsx`) leaves as it
     // is, and Jest cannot load it. Its CommonJS build is the same icons, one file each.
-    '^lucide-react-native/icons/(.*)$':
+    '^lucide-react-native/icons/(?!index$)(.+)$':
       '<rootDir>/node_modules/lucide-react-native/dist/cjs/icons/$1.js',
   },
 }
```

**Remediation brief**

- **Design intent:** Only single-icon files (`lucide-react-native/icons/<kebab-name>`, excluding `index`) may load runtime code from `lucide-react-native`, and only exported type names may be imported from the root. Every other subpath (`icons`, `icons/`, `icons/index`, `icons/index.mjs`, `dist/**`, nested paths) must fail lint, and Jest must refuse to resolve the `icons/index` barrel. Note that Biome's `patterns` evaluates gitignore-style globs in order, so listing `!lucide-react-native/icons/*` after `lucide-react-native/**` allows single-segment icon files while the trailing `lucide-react-native/icons/` and `lucide-react-native/icons/index*` entries re-forbid the trailing-slash and index barrels. If `lucide-react-native` ever adds a future single-icon file named `index-*`, `lucide-react-native/icons/index*` would reject it; narrowing to `lucide-react-native/icons/index` and `lucide-react-native/icons/index.*` avoids that if needed.
- **Full surface:** `biome.json:23-39` and `apps/app/jest.config.js:50-51`.
- **Must preserve:** All 24 valid `lucide-react-native/icons/<slug>` imports across the 6 UI files (`apps/app/app/channels/[channelId].tsx`, `apps/app/app/index.tsx`, `apps/app/app/quiet-hours.tsx`, `apps/app/src/chat-composer.tsx`, `apps/app/src/gif-picker.tsx`, `apps/app/src/ui/list-row.tsx`), all `import type { LucideIcon } from 'lucide-react-native'` imports (including `apps/app/src/ui/banner.tsx` and `apps/app/src/ui/header-icon-button.tsx`), all existing Biome recommended `style` rules, `pnpm lint`, `pnpm -r typecheck`, and `pnpm --filter @phon/app test`.
- **Do not touch:** The 6 UI `.tsx` files' icon imports (verified held in checks 1 and 2) and `apps/app/test/router/resolver.js` (unrelated Reanimated resolver).
- **Proof:** `node docs/reviews/phon-213/repro/check-subpath-barrels.mjs` exits 1 on HEAD (`biome=0` for both subpaths, `jest=passed` for `icons/index`) and exits 0 after the fix (`biome=1` for both, `jest=failed(1)` for `icons/index`). Also verify `pnpm lint` and `pnpm --filter @phon/app test` pass cleanly.

### 2. Empty root import (`import {}`) and empty root re-export (`export {}`) bypass `biome.json`, pass `tsc`, and bundle all 2,113 modules — LOW

- **Location:** `biome.json:27-36`
- **Attribution:** Introduced by this branch (`git show 391c6166ad304defa50d445da83c46770bc43de8:biome.json` has no `noRestrictedImports` entry; `git log --oneline --reverse -S'noRestrictedImports' 391c6166ad304defa50d445da83c46770bc43de8..HEAD` points to `4c8c56233e4d460281e42a0638e86370270bbcbc` `phon#213 Import each icon from its own file`).
- **Real-world trigger:** Deleting the last named icon or type from a root `lucide-react-native` import during refactoring leaves `import {} from 'lucide-react-native'`, or clearing a barrel re-export leaves `export {} from 'lucide-react-native'`. Both pass `pnpm lint` (exit 0) and `pnpm --filter @phon/app typecheck` (exit 0), and Expo's production Babel transform emits `require("lucide-react-native")` for both iOS and Android, pulling 2,113 modules into the bundle. Rated LOW because no file on this branch contains an empty root import or re-export, and for any file imported by a router test, Jest's removed root `moduleNameMapper` entry currently fails fast when loading `lucide-react-native`'s `.mjs` root (leaving only files outside the router test graph unguarded in CI).

**Evidence** — `biome.json:27-36`:

```json
              "lucide-react-native": {
                "allowImportNames": [
                  "IconNode",
                  "LucideIcon",
                  "LucideIconData",
                  "LucideIconNode",
                  "LucideProps"
                ],
                "message": "The package's root loads every icon it has. Import one icon from its own file: import House from 'lucide-react-native/icons/house'. Only types come from the root."
              },
```

**Failure mode** — In Biome 2.6.7, `noRestrictedImports` with `allowImportNames` checks each specifier inside `{ ... }`; with zero specifiers (`import {} from 'lucide-react-native'` or `export {} from 'lucide-react-native'`), `noRestrictedImports` emits no diagnostic at all. `export {} from 'lucide-react-native'` produces zero errors and zero warnings under `biome check`, `import {} from 'lucide-react-native'` produces only a non-fatal `lint/correctness/noUnusedImports` warning (exit 0), `tsc --noEmit` exits 0 for both under `verbatimModuleSyntax: true`, and Babel emits `require("lucide-react-native");`. Executed proof via `node docs/reviews/phon-213/repro/check-empty-root-reexport.mjs`:

- `export {} from root`: `biome=0 noRestrictedImports=false tsc=0 ios_lucide_modules=2113`
- `import {} from root`: `biome=0 noRestrictedImports=false tsc=0 ios_lucide_modules=skipped`

**Recommended fix** — Add a Biome GritQL plugin (`biome-plugins/no-empty-lucide-root.grit`) and register it in `biome.json`'s `plugins` array so empty value imports and empty re-exports from `lucide-react-native` fail `pnpm lint` with an error while `import type {}` / `export type {}` remain ignored:

```diff
--- /dev/null
+++ b/biome-plugins/no-empty-lucide-root.grit
@@ -0,0 +1,8 @@
+or {
+  `import {} from "lucide-react-native"`,
+  `import {} from 'lucide-react-native'`,
+  `export {} from "lucide-react-native"`,
+  `export {} from 'lucide-react-native'`
+} as $stmt where {
+  register_diagnostic(span=$stmt, message="The package's root loads every icon it has. Remove empty imports or re-exports from lucide-react-native.", severity="error")
+}
--- a/biome.json
+++ b/biome.json
@@ -1,5 +1,6 @@
 {
   "$schema": "https://biomejs.dev/schemas/2.6.7/schema.json",
+  "plugins": ["./biome-plugins/no-empty-lucide-root.grit"],
   "vcs": {
     "enabled": true,
     "clientKind": "git",
```

**Remediation brief**

- **Design intent:** Biome's built-in `noRestrictedImports` cannot simultaneously allow the 5 exported root types (`allowImportNames` or `invertImportNamePattern`) and reject empty specifier lists `{}` on the same module path. A small Biome GritQL plugin closes that AST gap for `import {}` and `export {}` (matching regardless of whitespace, newlines, or semicolons, and ignoring `import type {}` / `export type {}`) without disturbing the existing `allowImportNames` allowlist or forcing `noUnusedImports` to error repo-wide (which would break the pre-existing warning in `docs/reviews/phon-192/repro/process-async.cjs` or unrelated files). If a Biome upgrade ever changes GritQL plugin syntax, `pnpm lint` will fail fast at config load rather than silently skipping the rule.
- **Full surface:** `biome.json:1-5` and new file `biome-plugins/no-empty-lucide-root.grit`.
- **Must preserve:** All existing `import type { LucideIcon } from 'lucide-react-native'` imports, `import type {}` / `export type {}` no-op type syntax, `biome check .` formatting on `.grit` files (`register_diagnostic` on one line as formatted by Biome 2.6.7), and zero new errors/warnings in `pnpm lint` across all 560+ repo files.
- **Do not touch:** Do not promote `noUnusedImports` or `noUnusedVariables` globally as a substitute — that still misses `export {} from 'lucide-react-native'` (which `noUnusedImports` ignores).
- **Proof:** `node docs/reviews/phon-213/repro/check-empty-root-reexport.mjs` exits 1 on HEAD (`biome=0` for both forms, 2,113 iOS lucide modules on `export {}`) and exits 0 after the fix (`biome=1` for both forms). Also verify `pnpm lint` passes with 0 errors across the repo.

## Reviewed and Dismissed

- held: 1. iOS and Android production bundles exported via `expo export --platform ios --platform android --no-bytecode --source-maps --clear` both contain exactly 35 `lucide-react-native` modules (the 21 used icons plus 14 runtime helpers), 21/21 used icon SVG keys, and 0 unused or barrel icon modules.
- held: 2. All 24 icon imports (21 unique icons) across the 6 changed UI files resolve to the exact `.mjs` and `.js` icon files re-exported by `lucide-react-native`'s root bundle with identical `__iconData` in ESM and CJS.
- held: 5. Every non-empty runtime root form (named icon, default, namespace, bare side-effect, non-icon runtime exports `Icon`/`createLucideIcon`/`LucideProvider`/`useLucideContext`, `export *`, `export { House }`, `require()`, dynamic `import()`) and every `lucide-react-native/icons` form failed `biome lint` with `lint/style/noRestrictedImports` (exit 1); value-syntax `import { LucideIcon }` failed `tsc --noEmit` (`TS1484` under `verbatimModuleSyntax`) and Expo Babel stripped it completely.
- held: 6. All 5 exported types in `lucide-react-native/dist/types/lucide-react-native.d.ts` (`IconNode`, `LucideIcon`, `LucideIconData`, `LucideIconNode`, `LucideProps`) and inline `import('lucide-react-native').LucideIcon` pass `biome lint`, and Biome's recommended `style` rules (`useTemplate`, `useNodejsImportProtocol`) behave identically to `$BASE`.
- held: 7. `apps/app/jest.config.js` maps valid icon subpaths to `dist/cjs/icons/<slug>.js`, fails on missing/suffixed/empty icon subpaths, and fails fast on unmapped runtime root imports.
- held: 8. `CI=true pnpm exec jest --no-cache test/router/channel-composer.test.tsx test/router/admin-lists.test.tsx` passed 2/2 suites (31/31 tests) without `shared-transforms.js` or cached transforms.
- cleared: 9. `biome.json:21-41`, `apps/app/jest.config.js:29-33,50-51`, and the 6 UI `.tsx` diffs: `biome.json` is static read-only config, the UI changes touch only synchronous ES imports, and `lucide-react-native/dist/cjs/icons/*.js` is under `node_modules/` covered by `transformIgnorePatterns`, so `shared-transforms.js` never transforms it across concurrent Jest workers.
- cleared: 10. `apps/app/test/*.test.ts`: `git grep` shows no `node --test` file imports any of the 6 modified UI `.tsx` files or `lucide-react-native`.

## Verdict

**2 LOW breaks, 0 CRITICAL, 0 HIGH, 0 MEDIUM — no merge blockers.** The branch meets its core bundle, icon-equivalence, and router-test promises; both confirmed LOW breaks are lint/mapper edge-case follow-ups in `biome.json` and `apps/app/jest.config.js`.
