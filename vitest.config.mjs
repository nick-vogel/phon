import { defineConfig } from 'vitest/config'

// The root's own tests: the scripts in `scripts/` and their helpers in `scripts/lib/`. Each package
// runs its own tests from its own folder (`pnpm -r test`), so this config collects nothing else.
export default defineConfig({
  test: {
    include: ['scripts/**/*.test.mjs'],
    maxWorkers: 2,
  },
})
