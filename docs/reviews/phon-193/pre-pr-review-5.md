# Pre-PR review: phon#193 Scratch trees with linked workspace folders (adversarial)

**Branch:** `phon-193-scratch-tree` vs `b5af293bed88d8dce0713bb52090a983b97aa844` (merge base, phon#193 pre-PR review 3 remediation, closed)  
**Reviewed at:** HEAD `8d6bc52ab74b4a7b47ef4053d06467798e32d3f5` (phon#193 pre-PR review 1, open items closed, last commit named), 0 uncommitted files, 0 untracked files, 6 files total, +164 / −25  
**Reviewed against:** [phon#193](https://github.com/nick-vogel/phon/issues/193), AGENTS.md, testing rule 7 and the public repository rules  
**Date:** 2026-12-29  
**Reviewer:** GPT-6.3 Astra (high), adversarial pass

The range covers `scripts/lib/scratch-tree.mjs` (+23 / −5), its test (+68 / −18), `scripts/scratch-tree.mjs` (+2 / −1), `.claude/rules/testing.md` (+2 / −1) and the review records numbered 1 and 4 (+14 and +55). The records count toward the size only.

## What was verified and how

| Check                                               | Method                                                                                                                             | Result                                                                                                                    |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Checkout and source                                 | Checked origin, Phon instructions, review source, merge base and starting status                                                   | Correct repository and ticket, clean start                                                                                |
| Project checks                                      | Ran `pnpm gate` in the tree printed by `node scripts/scratch-tree.mjs` at HEAD                                                     | All seven passed, including the script, server and app suites                                                             |
| Regression coverage                                 | Ran the HEAD scratch-tree test file with the base implementation in a temporary tree                                               | Five of 25 cases failed on base. Four expected refusals and one missing tool behind a linked group. All passed on HEAD.   |
| External directories                                | Ran the direct package, group and linked-parent refusal tests, then exercised the CLI with an external app directory in both modes | Held. CLI exit 1, empty stdout, no partial tree or changes in the target                                                  |
| Install and push isolation                          | Ran the suite's local push, CI install, recursive install, rebuild, update and prune cases                                         | Held. Push failed. Package operations completed with the source packages unchanged.                                       |
| Two names for one group                             | Ran the preserved `shared` case against both revisions                                                                             | Broke on HEAD only, finding 1                                                                                             |
| One package linked to a separate internal directory | Ran the preserved `individual` case against both revisions                                                                         | Broke on both, finding 2                                                                                                  |
| One linked group with a unique destination          | Ran the preserved `group` control against both revisions                                                                           | Held on HEAD. The base lacked the dependency.                                                                             |
| Simultaneous current and named snapshots            | Started two default CLI calls and one with `--at HEAD` together, with a new Unicode filename and an ignored build file             | Held. Three different paths, the new file only in both current trees, the ignored file in none, workspace imports present |
| Staged changes, ordinary links and deletions        | Ran the script suite's dirty checkout, staged and unstaged link, broken link, alias, case change and ignored-file cases            | Held. Snapshot contents matched the checkout rules.                                                                       |
| Failed creation                                     | Ran the bad revision, absent packages and mismatched lockfile cases                                                                | Held. Errors surfaced and no temporary trees remained.                                                                    |
| A second tree after a partial install               | Ran the real offline install and prune case from the script suite                                                                  | Held. Borrowing requested `--install`, which restored the dependency.                                                     |

**Overall:** A normal Phon tree passed the full gate. With two workspace names for the same directory the default command regressed, and a separate package link can still yield an unusable tree. Both fixtures run with their own install. The ticket describes refusing an install. I assessed isolation by the existing testing rule 7 and the base suite, which deliberately allow an install that leaves the checkout intact.

## Confirmed Issues

### 1. Two workspace groups pointing to the same directory stop tree creation — MEDIUM

- **Location:** `scripts/lib/scratch-tree.mjs:72-85,95-96,134-136`
- **Attribution:** Introduced. The base's `workspaceFolders` at lines 63-68 skipped linked groups. The last change shown by `git log -S'path !== group && isFolder(full)'` was `eb9d93c` (phon#193 pre-PR review 1, open item follow-up: a linked folder of packages kept its packages from the tree). It removed the group filter without accounting for repeat destinations. The same fixture succeeded on the base.
- **Real-world trigger:** A developer keeps the old group name as a relative link while moving workspace projects between `packages` and `apps`. Both patterns are in this repository's workspace configuration. The default command fails even after a successful install. The current Phon checkout has separate groups.

**Evidence**

```js
if (path !== group && isFolder(full)) found.push(path)
```

```js
for (const folder of workspaceFolders(tree)) {
  const own = join(folder, 'node_modules')
  if (existsSync(join(root, own))) linkPackages(root, join(root, own), join(tree, own))
}
```

**Failure mode**

With `packages -> apps`, the source and the independently installed tree both run the tool and print 42. Borrowing first creates `apps/tool/node_modules`, then tries to create that same directory under `packages/tool`. The second call fails with `EEXIST` and the command leaves no tree.

**Recommended fix**

Keep a set of resolved in-tree package destinations in the workspace enumeration. Validate the group and each target before collecting any package. Emit each physical destination once, retaining a usable source path. Keep the strict directory creation in the linker so unrelated collisions still surface.

**Remediation brief**

- **Design intent:** The cleanup and borrowing passes need the same package inventory. A link to a group can be the only route to real packages. Two routes to the same package require one private dependency directory.
- **Full surface:** Change `scripts/lib/scratch-tree.mjs:66-85`. Verify both consumers at lines 134-137 and 163-165, and the directory creation at 95-96. Add the duplicate-group case next to `scripts/lib/scratch-tree.test.mjs:156-178`. The only production entry point is `scripts/scratch-tree.mjs:22-25`.
- **Must preserve:** Keep the link itself, the unique linked group control, the checks for external groups and children, and workspace-relative imports. Keep cleanup and rethrow at lines 174-176 if resolution or creation fails. Run `pnpm test:scripts` and the `group` control below.
- **Do not touch:** The install fallback and lockfile comparison. See the partial-install and failed-creation results below.
- **Proof:** Run `node docs/reviews/phon-193/repro/workspace-aliases.mjs shared` from the repository root. HEAD exits 1 at the second mkdir. Both modes must run the dependency and exit 0. Also run `node docs/reviews/phon-193/repro/workspace-aliases.mjs group` to check that a unique linked group still works.

### 2. An individually linked package can lose its only dependency — LOW

- **Location:** `scripts/lib/scratch-tree.mjs:33-37,66-85,134-136`
- **Attribution:** Pre-existing, untouched in effect. The base at line 67 filtered on `isFolder(join(tree, folder))`. The replacement in `8de4694` (phon#193 pre-PR review 1, open item: a package folder that leads out of the tree let pnpm install behind it), found with `git log -S'filter((folder) => isFolder'`, still requires a real directory at the last path component. Both revisions failed identically.
- **Real-world trigger:** A developer moves a package to `libs/tool` and keeps it in the workspace through `packages/tool -> ../libs/tool`. This layout is absent from the current checkout. The existing alias test already has a second, direct route to the destination. This narrower pre-existing gap has an explicit install workaround.

**Evidence**

```js
const isFolder = (path) => lstatSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false
```

```js
if (path !== group && isFolder(full)) found.push(path)
if (!leadsToFolder(full)) continue
```

**Failure mode**

The install writes the dependency under `libs/tool/node_modules`. The link passes validation but the target never enters the list of packages to borrow. Creation succeeds, then Node reports `Cannot find module 'lib'` when the tool runs. The actual installed lockfile matched the project lockfile, and both the source tool and the independently installed control printed 42.

**Recommended fix**

Use the validated target of an internal package link when it is the only route to that package. Count it once alongside ordinary folders using the same destination set as finding 1. Exclude the workspace root itself and retain the checks for files, dangling links and external directories.

**Remediation brief**

- **Design intent:** An in-tree workspace package needs its own dependency folder even when its only workspace entry is a link. An alias of an already visited package must share that folder.
- **Full surface:** Review the predicates at `scripts/lib/scratch-tree.mjs:33-37` and collection at lines 66-85. Cover both cleanup at 163-165 and borrowing at 134-137. Preserve the linker's workspace resolution at 95-110. Extend `scripts/lib/scratch-tree.test.mjs:167-178` with a target outside both workspace globs.
- **Must preserve:** Test an ordinary alias and an otherwise unlisted target. Keep the existing checks at lines 139-165 for directories outside the tree. A resolution error must still propagate through the cleanup at `scripts/lib/scratch-tree.mjs:174-176`. Run `pnpm test:scripts` and both other fixture modes.
- **Do not touch:** Snapshot copying or the CLI error mapping. See the simultaneous snapshots and external-directory results below.
- **Proof:** Run `node docs/reviews/phon-193/repro/workspace-aliases.mjs individual` from the repository root. The borrowed tree currently fails to load the package. Both modes must exit 0.

## Reviewed and Dismissed

- held: The external-directory tests and both CLI calls rejected the links and removed the failed trees.
- held: The push failed and the CI package commands left the source package snapshots unchanged under testing rule 7.
- held: The single linked group resolved its dependency in both modes on HEAD.
- held: Simultaneous snapshots had separate paths and selected the right files, including the uncommitted Unicode name.
- held: Staged, unstaged, broken and ordinary links, deletions and ignored files passed the script suite.
- held: Unknown revisions, missing packages and mismatched lockfiles failed cleanly.
- held: A second tree after prune requested its own install and recovered with it.

## Verdict

One MEDIUM merge blocker (1) and one LOW follow-up (2). Zero CRITICAL or HIGH findings.

## Remediation: 2026-12-29

| Finding    | Commit                                                                                                | Proof                                                                                         | Verify verdict                                                                           |
| ---------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 1 (MEDIUM) | `71b739f` phon#193 pre-PR review 5 finding 1: two names for one folder of packages stopped the script | red to green: `node docs/reviews/phon-193/repro/workspace-aliases.mjs shared`, and a test     | fixed, except where the link's capitals differ from the folder's                         |
| 2 (LOW)    | the same commit, since listing each folder once by its real path covers it                            | red to green: `node docs/reviews/phon-193/repro/workspace-aliases.mjs individual`, and a test | half-fixed: `--at` a commit whose links differ from the checkout's still misses packages |

The verify pass found three introduced defects, all LOW, so the round stopped without a rework. Git tracks no links in Phon, so none of them can happen in its checkout.

### Known regressions, deferred

- LOW: with `--at` a commit where a folder of packages is a link and the checkout has a real folder, the tree is made without those packages. Introduced by `71b739f`, verdict "`--at` a commit with a linked group silently loses packages". `--install` works.
- LOW: on a disk that ignores case, a link whose capitals differ from the folder's counts as a second folder, and the script stops with `EEXIST`. Introduced by `71b739f` for one package, verdict "a link whose case differs still stops the script". No tree is left behind.
- LOW: a package folder that is a link into the root `node_modules` is no longer refused in the default mode. Introduced by `71b739f`, verdict "a link through the root `node_modules` is no longer refused". Five pnpm commands in such a tree left the checkout's packages the same.
