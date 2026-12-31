import { defineConfig } from 'vitest/config'

// The root's own tests: the scripts in `scripts/` and their helpers in `scripts/lib/`, and the runner
// and graders of the evals in `evals/`, without a live session. Run via
// `pnpm test:scripts` locally and in CI's `tooling` job; each package runs its own tests via
// `pnpm test` (`pnpm -r test`), so this config collects nothing else.
export default defineConfig({
  test: {
    include: ['scripts/**/*.test.mjs', 'evals/**/*.test.mjs'],
    isolate: false,
    // Many of these tests start git and Node over and over. The longest of `scripts/` takes 1 s on a
    // quiet machine, and took 30 s at a load of 145 on 14 cores (2026-12-29). Those of the evals'
    // runner wait for processes to end, 5 s at a load of about 10 (2026-12-31).
    testTimeout: 60_000,
    maxWorkers: process.env.CI ? 4 : 2,
  },
})
