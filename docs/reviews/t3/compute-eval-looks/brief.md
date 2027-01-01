# Look only at young processes when an eval session ends

It stands in for an issue. Nick asked on 2026-12-31 for the places where CPU and memory held this repository's agents up.

## 1. What should change, and why?

When a session of `pnpm evals:history` ends, the runner looks for what it left running, up to ten times a second. Each look asked macOS for the working folder and the environment of every process of the machine, over 800 of them. The runner's own tests do that about 150 times, and they were the most expensive test file in `pnpm gate`. A session can only have started a process that is younger than the runner, so the runner now asks about those alone.

## 2. How will we know it works?

- [ ] `evals/history-runner.test.mjs` passes and uses less CPU.
- [ ] Everything a session or a grader started is still ended: in another folder, in a group of its own, after its parent ended, or started while the session ends.

## 3. What must stay true?

- No process that a session started is missed, also after the Mac slept.
- No process outside the session's folders is ended.

## 4. What is the risk?

Low: it runs only in the evals and their tests. The harm to look for is a process that stays behind, which could keep using the plan.
