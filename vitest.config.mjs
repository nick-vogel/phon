import { defineConfig } from 'vitest/config'

// The root's own tests: the scripts in `scripts/` and their helpers in `scripts/lib/`. Run via
// `pnpm test:scripts` locally and in CI's `tooling` job; each package runs its own tests via
// `pnpm test` (`pnpm -r test`), so this config collects nothing else.
export default defineConfig({
  test: {
    include: ['scripts/**/*.test.mjs'],
    isolate: false,
    maxWorkers: process.env.CI ? 4 : 2,
  },
})
