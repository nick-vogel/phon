# Pre-PR review: phon#213 Bundle only the icons the app uses

**Branch:** `phon-213-icon-imports` vs `origin/main` (merge-base `7d694e1726ec67367b4737b4ab56a645fbf014a4`, Merge pull request #197 from nick-vogel/phon-193-scratch-tree)
**Reviewed at:** HEAD `4c8c56233e4d460281e42a0638e86370270bbcbc` (phon#213 Import each icon from its own file), 0 uncommitted files, 0 untracked files, 8 files total, +52 / −30
**Reviewed against:** [nick-vogel/phon#213](https://github.com/nick-vogel/phon/issues/213), `AGENTS.md`, `CLAUDE.md`, the global review rules and `.claude/rules/`. Fresh review of the full branch. No separate brief or prior ticket review.
**Date:** 2026-12-30
**Reviewer:** Codex (gpt-6.3-astra) + verify pass

## What was verified and how

| Check                   | Method                                                                                                                                                                                                                         | Result                                                                                                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Project checks          | `pnpm gate`                                                                                                                                                                                                                    | All seven passed, including lint, workspace types, tree and commit privacy checks, script tests, server tests and app tests including Jest Router.                                         |
| Native bundles          | `pnpm --filter @phon/app exec expo export --platform ios --platform android --max-workers 2 --output-dir "$(mktemp -d)" --source-maps`. Compared each Hermes map's Lucide icon paths with the distinct imports.                | Both contain the exact same 21 icons and 14 shared Lucide modules. Neither contains the root module or icons index. Metro warned about Expo Router resolution and completed both exports.  |
| Icon identity and props | Compared all six TSX files with their merge-base versions after removing Lucide imports. For each old binding, checked the installed root module's re-export against the new file and compared the ESM and CommonJS icon data. | All 24 bindings match, including repeated uses. All six file bodies match. Sizes, colours, and rendering code are unchanged. No dependency or lockfile edits. No device screenshots taken. |
| Import restrictions     | Ran the installed Biome with the branch configuration on temporary TSX files. Tested named, aliased, mixed, namespace, default, side-effect, re-export, dynamic and CommonJS forms.                                            | Each tested runtime form failed except the empty named import in finding 1. The icons entry point failed. The five declared type exports and individual icon imports passed.               |
| Empty import            | Ran the saved probe with the base and branch configs. Checked the input under the app's TypeScript config and compiled it with Expo's installed Babel preset for both native platforms.                                        | Both configs warned and exited 0. TypeScript accepted it. Both transforms emitted a root require. A scratch configuration raising unused imports to errors in app code passed the probe.   |
| Scope and hygiene       | `git diff --check`, repository-wide import search, commit metadata and both root instruction files                                                                                                                             | Clean diff. GitHub noreply author and committer. Only type imports remain at the root in app code.                                                                                         |
| Test audit              | Compared the changed paths and the Jest configuration                                                                                                                                                                          | No test cases added or changed. The router suite ran against the new mapping.                                                                                                              |

The vendor references were [Lucide optimizations](https://lucide.dev/guide/react-native/advanced/optimizations), [Jest module mapping](https://jestjs.io/docs/configuration#modulenamemapper-objectstring-string--arraystring), [Expo's Babel preset](https://docs.expo.dev/versions/latest/config/babel/), [Biome import restrictions](https://biomejs.dev/linter/rules/no-restricted-imports/javascript/) and [unused imports](https://biomejs.dev/linter/rules/no-unused-imports/javascript/) (rung 3). The checks above used the installed packages.

**Overall:** Both native exports contain exactly the intended icons. The current app passes all checks. One uncommon edit can leave a runtime import that the new lint rule accepts.

## Approach decisions

- Keep the direct imports, the root type allowlist and the Jest mapper. For the empty import, use the existing Biome correctness rule in the app source directories. This avoids a second import checker.

## Confirmed Issues

### 1. Lint accepts an empty root import that Expo keeps at runtime (LOW)

- **Location:** `biome.json:20-37`
- **Attribution:** Introduced, as a gap in the new guard. `git show 7d694e1:biome.json` has only the recommended preset. `git log --oneline --reverse -S'allowImportNames' 7d694e1..HEAD` identifies `4c8c562` (phon#213 Import each icon from its own file). The base accepted all root imports. This branch introduces no empty import in shipped code.
- **Real-world trigger:** A developer moves the last icon out of a named import and leaves the braces behind. LOW because this requires a future edit, produces a warning and has no effect on the current bundles.

**Evidence**

```tsx
import {} from 'lucide-react-native'
```

**Failure mode**  
The named allowlist has no binding to reject. Biome reports only `lint/correctness/noUnusedImports` and exits 0. Expo's production Babel transform emits `require("lucide-react-native");` for both iOS and Android. A plain side-effect import of the same module fails lint. The issue requires lint to reject runtime root imports.

**Recommended fix**  
Add this top-level override in `biome.json` alongside the existing linter configuration.

```json
{
  "overrides": [
    {
      "includes": ["apps/app/app/**", "apps/app/src/**"],
      "linter": { "rules": { "correctness": { "noUnusedImports": "error" } } }
    }
  ]
}
```

**Remediation brief**

- **Design intent:** Runtime imports should load individual icons. Root imports of the library's types disappear during compilation. The lint check should catch accidental loads before a developer needs to inspect a bundle.
- **Full surface:** `biome.json:18-44` is the only configuration to change. Cover both route files in `apps/app/app/` and components in `apps/app/src/`. The override also makes other unused imports errors in these directories. The focused check found none in the 107 files it checked.
- **Must preserve:** Keep the named and side-effect import bans, the icons entry point ban and all five type exports. Keep ordinary per-icon imports green. Leave lint severity outside app source unchanged. Run the saved probe and `pnpm gate`, including the app router tests.
- **Do not touch:** The six TSX files, dependency manifests and `apps/app/jest.config.js:46-52`. See the icon identity and resolver checks below.
- **Proof:** From the repository root run `sh docs/reviews/phon-213/repro/check-empty-import.sh`. It exits 1 on this branch and 0 with the scoped override in a temporary configuration. It also requires a valid type and icon import pair to pass. Run `pnpm exec biome check apps/app/app apps/app/src --only=correctness/noUnusedImports` to check the wider effect.

## Needs Further Investigation

None.

## Reviewed and Dismissed

- **Different artwork or runtime defaults.** The old root bindings re-export the same defaults, and each CommonJS file has the same icon data as the matching native module. The new mapper retains the existing CommonJS strategy.
- **Other import spellings.** The allowlist covers all five types explicitly exported by the installed package. It also rejects type-only namespace imports and type queries on icon values. The app uses neither. The alternate path `lucide-react-native/icons/index` passes the lint rule but a named import fails the app typecheck with TS7016. Neither bundle contains that index.
- **Two instruction files.** `CLAUDE.md` contains only `@AGENTS.md`. The same instructions apply through both files.

## Minor / nits

None.

## Test quality

The branch adds no tests and changes no assertions. The test configuration maps per-icon imports to real CommonJS modules. The tautology and removal-test audit does not apply.

## Before opening the PR

- **CI readiness:** All seven project checks passed. Both native exports succeeded.
- **Commit hygiene:** The reviewed commit was clean. The review document and its reproduction are separate from that commit.
- **Likely reviewer ask:** The bundle evidence comes from both native source maps. Appearance was checked by matching module identity, icon data and unchanged render code.

## Verdict

**Ready to open a PR with one LOW follow-up.** Zero CRITICAL, HIGH or MEDIUM findings. No blocking fixes. Finding 1 concerns future lint enforcement.
