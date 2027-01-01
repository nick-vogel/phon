# Add an eval of the mistakes agents repeat here

It stands in for an issue. Nick asked on 2026-12-31 for the failures that come back in the agent history of this repository as an eval, on the pattern of Stillstats' `pnpm evals:history`.

## 1. What should change, and why?

A fix to `AGENTS.md`, a rule or a script is a guess today: nothing tells whether agents do better with it. `pnpm evals:history` gives work that agents got wrong before to real Claude Code sessions, on the maintainer's own subscription, against the working tree as it stands, and grades each run with a script.

## 2. How will we know it works?

- [ ] Each task fails a session that did nothing, and passes one that did the work with no slip.
- [ ] A session works in a throwaway copy with no remote, no `evals/` and no review folder that speaks of the evals. Its shell reaches no host and cannot read the transcripts, credentials or this repository.
- [ ] The run ends every session at the first event that says anything but the subscription pays.
- [ ] A slip that a line in the maintainer's own `~/.zshrc` hides still shows.
- [ ] Results never land in a checkout, since a stream can quote the machine.
- [ ] Nothing a session started outlives the run.

## 3. What must stay true?

- No app code and no CI workflow changes. CI runs the harness's own tests in `pnpm test:scripts`, and no live session.
- No name, message or path from a real church, and no private term, in a task (`.claude/rules/public-repository.md`).
- Active checks stay as they are.

## 4. What is the risk?

Low. It adds files under `evals/`, one `package.json` script and one line to the root Vitest config. The harm to look for is a session that gets out of its fence, and a grader that passes bad work or fails good work.
