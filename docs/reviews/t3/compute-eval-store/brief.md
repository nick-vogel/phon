# Let eval sessions read the store of compiled packages

It stands in for an issue. Nick asked on 2026-12-31 for the places where CPU and memory held this repository's agents up.

## 1. What should change, and why?

The router tests take Babel's output for installed packages from a store in `~/Library/Caches/phon/jest-packages`. A session of `pnpm evals:history` works in a sandbox that closes the home folder, so it could not read the store and compiled every package again. The sandbox settings now let a session read that one folder.

## 2. How will we know it works?

- [ ] A router suite in a real session takes its packages from the store.
- [ ] The folder that the sandbox opens is the one that `apps/app/test/router/shared-transforms.js` uses.

## 3. What must stay true?

- A session cannot write to the store, so it cannot change what other checkouts run.
- Everything else in the home folder stays closed.

## 4. What is the risk?

Medium: it opens one more folder to a session. It holds compiled public packages and no one's data. Sessions also get faster, so compare their seconds only with runs from after this change.
