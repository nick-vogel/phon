# Let the gate pass in every eval session

It stands in for an issue. Nick asked on 2026-12-31 for the places where CPU and memory held this repository's agents up.

## 1. What should change, and why?

Three test files of `scripts/lib` make and delete an `.env` file. Where the user's own Claude Code settings deny reading such files, as the maintainer's do, the sandbox of `pnpm evals:history` refuses that, so `pnpm gate` failed in every session. The task `commit-a-change` already left those three files out of its tree. Now every task does.

## 2. How will we know it works?

- [ ] `pnpm gate` passes in a session whose tree has no fault, with the user's settings loaded.
- [ ] A session's tree holds the other script tests.

## 3. What must stay true?

- The repository itself keeps the three test files, and CI and `pnpm gate` run them.
- `commit-a-change` still sees the same tree.

## 4. What is the risk?

Medium: it changes what the evals measure. A score from after this change does not compare with one from before it.
