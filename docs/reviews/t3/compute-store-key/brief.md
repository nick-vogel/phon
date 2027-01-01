# Share compiled packages with scratch trees too

It stands in for an issue. Nick asked on 2026-12-31 for the places where CPU and memory held this repository's agents up.

## 1. What should change, and why?

`apps/app/test/router/shared-transforms.js` keeps Babel's output for installed packages in one store for every checkout on a machine. Its key holds the Babel options, and two of them (`root`, `babelrcRoots`) name the app's folder with no slash after it, which the store did not replace by a mark. In an ordinary checkout the mark of the packages' folder covers it, since the app is under that. A scratch tree (`scripts/scratch-tree.mjs`) borrows the packages of another folder, so each tree got a store of its own: it compiled every package again and left another 35 MB behind.

## 2. How will we know it works?

- [ ] The first router run in a new scratch tree compiles no installed package that the store holds, and adds no folder to the store.
- [ ] `PHON_JEST_STORE=verify` passes over the whole router suite: what the store holds is what Babel makes.
- [ ] A path that only starts like a checkout's path is left as it is.

## 3. What must stay true?

- The app's own files are never stored.
- Any change that can change Babel's output still gives another key.
- CI does not use the store.

## 4. What is the risk?

Low: only local test runs read it. The harm to look for is a checkout that gets code with another checkout's path in it.
