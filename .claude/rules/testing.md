# Testing

Keep `pnpm test` fast, low-friction, and focused on real runtime regressions so it can run locally on every change
without making a laptop chug.

## Rules

1. **Test behavior at the cheapest honest seam.** Unit-test pure logic, parsing, formatting, validation, caching, and
   state transitions in-process (`node --test`). Reserve Miniflare/Durable Object tests (`apps/server`) and Expo Router
   Jest tests (`apps/app/test/router`) for thin integration rings covering real Worker/DO storage, auth/isolation,
   WebSocket/push wiring, and real screen/router navigation. Keep security, tenant-isolation, child-safety, and
   preview-config invariants tested against the real bindings.
2. **Do not test fixed copy, hex colours, or style property values.** Follow the global rule on copy tests: do not
   assert that fixed prose is present verbatim, nor JSX reading order, raw hex literals, exact contrast ratios, pixel
   sizes, or verbatim mirrors of exported colour/config objects. Observing a runtime branch through its rendered
   label/error text, enforcing rules over copy from outside the copy, and structural guards that catch real regressions
   (such as token-only colour enforcement in `colour-literals.test.ts`, WCAG AA contrast sweeps, dark-mode native header
   wiring, worklet compilation in `chat-patch-worklets.test.ts`, and cross-package Android notification channel sync)
   stay.
3. **Do not exhaustively test fakes or test helpers.** Keep compact conformance checks where a fake mirrors an external
   contract (Planning Center, Expo Push, KLIPY), and keep `apps/server/test/network.test.ts` as the fail-closed
   outgoing-fetch guard for the server test isolate. Avoid maintaining standalone unit suites for trivial formatting
   helpers already exercised by real CLI tests.
4. **Avoid per-test filesystem, Durable Object, Jest-VM, and wall-clock churn.** Share read-only git fixtures via
   `beforeAll`/`afterAll` or `globalSetup` (never `process.once('exit')` inside worker helpers, and always clean up
   temp directories). Reset router fakes and public session state between tests so related router flows share a suite
   instead of booting a new Jest VM per test, and keep one-way module latches isolated with `jest.isolateModules` or a
   dedicated file rather than adding test hooks to shipped code. Consolidate `it.each` validation tables onto shared
   seeded churches, mock timer waits (`Retry-After`, pacing) from the test side rather than sleeping on the wall clock,
   and never shrink real async settle, rate-limit period, or negative-assertion windows to margins that flake under
   saturated CI runners.
5. **Keep slow non-app script checks out of the default `pnpm test` loop, and keep `maxWorkers: 2` locally.**
   Repo/release/privacy script suites and the evals' own (`pnpm test:scripts`, `scripts/**/*.test.mjs` and
   `evals/**/*.test.mjs`) run through their own script and
   stay gated in CI's parallel `test-scripts` job feeding `Lint, type check and test`. Keep `maxWorkers: 2` locally in
   `vitest.config.mjs` (which overrides to 4 in CI via `process.env.CI`) and in `apps/app/jest.config.js`, and
   `--test-concurrency=2` in `apps/app/package.json`, so concurrent local worktrees do not starve a laptop: without the
   flag `node --test` starts a process for every core but one. Run `pnpm test:scripts` locally whenever changing
   `scripts/` or `evals/`. Before a commit run `pnpm gate`, not a script of your own: it runs the checks at once, leaves
   out the suites your change cannot reach (`--all` runs them too, and so does CI), and waits while another worktree's
   gate runs, so give the command a time limit of 10 minutes.
6. **Turn a simulator or emulator off when the check on it ends.** An idle booted iPhone simulator held 10.7 GB of
   memory on 2026-12-27, for as long as it stayed booted. Closing the Device panel leaves it running.
7. **Break or compare code in a scratch tree, never in a copy of the checkout.** `node scripts/scratch-tree.mjs`
   prints the path of a throwaway tree with the current files, uncommitted ones included, and `--at origin/main` gives a
   commit's. It took under a second on 2026-12-29, where copies of the whole checkout took 16 to 55 s. Every suite and check runs
   there. It borrows this checkout's packages through links, so pass `--install` before you edit a package's own files
   under `node_modules` there, or run pnpm with `--node-linker=hoisted`. Any other pnpm command that adds or removes
   packages there leaves this checkout's alone. A tree made from such a changed tree can need `--install`, and the script
   says so. Remove the tree with `rm -rf` when done.
