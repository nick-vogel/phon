import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { configDefaults, defineConfig } from 'vitest/config'
import { BaseSequencer, type TestSpecification } from 'vitest/node'
import { FLAGS } from './src/flags.ts'

/**
 * Starts `caller-limits.test.ts` first, which can wait up to 15 s for the next rate-limit minute
 * (`inOneLimitPeriod`). Vitest starts the largest files first, so this small one came last in CI, and
 * the whole run then waited for it. `email-sign-in.test.ts` waits too, but is large enough to start early.
 */
class LimitWaitsFirst extends BaseSequencer {
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const waits = (file: TestSpecification) => file.moduleId.endsWith('/caller-limits.test.ts')
    const sorted = await super.sort(files)
    return [...sorted.filter(waits), ...sorted.filter((file) => !waits(file))]
  }
}

export default defineConfig({
  plugins: [
    cloudflareTest({
      // The test entry, not src/index.ts: it is the only Worker that accepts test identities.
      main: './test/support/test-worker.ts',
      wrangler: { configPath: './wrangler.jsonc' },
      miniflare: {
        // Test values for the Planning Center OAuth application's secrets, the email hash key and
        // the KLIPY API key. Each flag's var holds its registry default, which replaces the
        // wrangler.jsonc value: a test that needs another value turns it (test/support/flags.ts).
        bindings: {
          PCO_CLIENT_ID: 'phon-test-client',
          PCO_CLIENT_SECRET: 'phon-test-secret',
          EMAIL_HASH_KEY: 'phon-test-email-hash-key',
          KLIPY_API_KEY: 'phon-test-klipy-key',
          ...Object.fromEntries(Object.values(FLAGS).map((flag) => [flag.variable, flag.default])),
        },
        // A local bucket, which replaces the wrangler.jsonc binding: no test reaches a real one,
        // even if that binding later sets `remote: true`.
        r2Buckets: { IMAGES: 'phon-images-test' },
      },
    }),
  ],
  test: {
    include: ['test/**/*.test.ts'],
    // The configuration and pure unit tests run directly in Node through `node --test`.
    exclude: [...configDefaults.exclude, 'test/config/**', 'test/unit/**'],
    setupFiles: ['./test/support/setup.ts'],
    // WebSockets to Durable Objects are not supported with per-file storage isolation (the
    // integration's known issues), so the files of one worker share one runtime. Each test seeds its
    // own church or shares a seeded church fixture with unique tokens, and `setup.ts` clears the
    // shared registry and caches after every test. Each worker starts a runtime of its own, with its
    // own storage, so CI uses all 4 of its runner's cores, and one worker locally leaves the laptop
    // to the other worktrees.
    maxWorkers: process.env.CI ? 4 : 1,
    // Four runtimes writing at once can stall together on the disk for seconds (phon#138), and so can
    // one on a loaded machine: a test took 5.2 s beside the other checks (2026-12-29).
    testTimeout: 30_000,
    isolate: false,
    sequence: { sequencer: LimitWaitsFirst },
  },
})
