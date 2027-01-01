# Leave out of the gate what a change cannot reach

It stands in for an issue. Nick asked on 2026-12-31 for the places where CPU and memory held this repository's agents up.

## 1. What should change, and why?

`pnpm gate` ran every suite before each commit, whatever changed. Most pull requests touch one package: of the 75 merged between 2026-12-24 and 2026-12-31, 35 could not reach the server's suite, 10 of them not the app's either, and 11 more could not reach four slow files of the script tests. So the gate compares the working tree with the commit where the branch left `origin/main`, and leaves out a suite when every changed path is one it never reads. `pnpm gate --all` runs everything.

## 2. How will we know it works?

- [ ] A change in `apps/app` alone runs no server suite, and runs the script tests without the four files that only work in repositories they make.
- [ ] A change in the server, in `packages/` or in a file at the root runs every suite. A path that the gate does not know runs every suite.
- [ ] Committed, staged, unstaged, untracked, deleted and renamed files all count as changed.
- [ ] When git cannot tell what changed, every suite runs.
- [ ] The output names what was left out.

## 3. What must stay true?

- CI runs every suite on every pull request, and nothing merges without it.
- Lint, the type check and both privacy checks always run.
- The evals read the gate's last line, `gate: all <n> checks passed`.

## 4. What is the risk?

Medium: a suite that starts to read a folder the gate says it never reads would fail in CI and not before the commit. No failure can reach `main` that way.
