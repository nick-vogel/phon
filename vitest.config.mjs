import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig } from 'vitest/config'

/**
 * The `PATH` of the tests, with git's own folder first on a Mac. There `/usr/bin/git` only looks up the
 * git of Xcode and starts it, which takes longer than most of what these tests ask of git. One run asks
 * over a thousand times, and that took a sixth of its CPU (2026-12-31). It stays as it is where the
 * developer names a folder for git's helpers, which can hold another git, and where git does not answer.
 */
function pathOfTests() {
  const { PATH, GIT_EXEC_PATH } = process.env
  if (process.platform !== 'darwin' || GIT_EXEC_PATH !== undefined) return PATH
  const folder = spawnSync('git', ['--exec-path'], {
    encoding: 'utf8',
    timeout: 10_000,
  }).stdout?.trim()
  return folder && existsSync(join(folder, 'git')) ? `${folder}:${PATH}` : PATH
}

// The root's own tests: the scripts in `scripts/` and their helpers in `scripts/lib/`, and the runner
// and graders of the evals in `evals/`, without a live session. Run via
// `pnpm test:scripts` locally and in CI's `test-scripts` job; each package runs its own tests via
// `pnpm test` (`pnpm -r test`), so this config collects nothing else.
export default defineConfig({
  test: {
    include: ['scripts/**/*.test.mjs', 'evals/**/*.test.mjs'],
    isolate: false,
    env: { PATH: pathOfTests() },
    // Many of these tests start git and Node over and over. The longest of `scripts/` takes 1 s on a
    // quiet machine, and took 30 s at a load of 145 on 14 cores (2026-12-29). Those of the evals'
    // runner wait for processes to end, 5 s at a load of about 10 (2026-12-31).
    testTimeout: 60_000,
    maxWorkers: process.env.CI ? 4 : 2,
  },
})
