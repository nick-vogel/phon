# Start git itself in the script tests, not macOS's launcher

It stands in for an issue. Nick asked on 2026-12-31 for the places where CPU and memory held this repository's agents up.

## 1. What should change, and why?

On a Mac `/usr/bin/git` only looks up the git of Xcode or the command line tools and starts it. A `git --version` takes 11 ms through it and 4 ms without it. `pnpm test:scripts` starts git over a thousand times. So `vitest.config.mjs` puts the folder that `git --exec-path` names, which holds git itself, first on the tests' `PATH`.

## 2. How will we know it works?

- [ ] `pnpm test:scripts` uses less CPU on a Mac and every test still passes.
- [ ] On Linux, as in CI, `PATH` is what it was.

## 3. What must stay true?

- The tests run the same git version as before.
- `pnpm gate`, CI and the scripts themselves stay as they are.

## 4. What is the risk?

Low: one test configuration. The harm to look for is a test that now finds another program than before.
