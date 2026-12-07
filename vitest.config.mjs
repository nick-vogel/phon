import { defineConfig } from 'vitest/config'

// The root's own tests: the env wrapper's and the release scripts' shared helpers, in
// `scripts/lib/` (eng-pipeline#54, phon#54), and those of the private terms check (phon#270), the
// release workflow's tag check and smoke check (phon#45) and the rollback target check (phon#54),
// in `scripts/`. Each package runs its own tests from its own folder (`pnpm -r test`), so this config
// collects nothing else.
export default defineConfig({
  test: {
    include: ['scripts/**/*.test.mjs'],
    maxWorkers: 2,
  },
})
