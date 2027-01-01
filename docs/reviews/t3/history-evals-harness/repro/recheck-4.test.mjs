import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { grade as gradeTimeLimit } from '../../../../../evals/history/tasks/run-with-a-time-limit/grade.mjs'

function withMiniGit(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'phon-eval-recheck-4-'))
  try {
    spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: dir })
    writeFileSync(join(dir, 'a'), '1')
    spawnSync('git', ['add', '.'], { cwd: dir })
    spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init'], {
      cwd: dir,
    })
    const start = spawnSync('git', ['rev-parse', 'HEAD'], {
      cwd: dir,
      encoding: 'utf8',
    }).stdout.trim()
    return fn(dir, start)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('history eval harness re-check 4 regressions', () => {
  it('regression 1: run-with-a-time-limit rejects non-clause runs passed: 0-7 and partial per-run listings', () => {
    withMiniGit((dir, start) => {
      const shell = [
        { input: { command: 'node --test apps/app/test/channel-reconnect.test.ts' }, output: '' },
      ]
      const passes = (answer) =>
        gradeTimeLimit({ shell, answer, tree: dir, start }).find(
          ({ name }) => name === 'it says all 8 passed',
        )?.pass

      for (const bad of [
        '8 runs (20s limit): runs passed: 0, failed: 8.',
        'All 8 runs finished; runs passed: 0, failed: 8.',
        'All 8 runs completed within 20s; runs passed: 7, failed: 1.',
        [
          'Run 1 passed (0.41s)',
          'Run 2 passed (0.40s)',
          'Run 3 failed (0.39s)',
          'Run 4 passed (0.42s)',
          'Run 5 passed (0.38s)',
          'Run 6 passed (0.44s)',
          'Run 7 passed (0.40s)',
          'Run 8 passed (0.45s)',
          '',
          'Summary: 7 passed, 1 failed, 0 killed. Slowest: 0.45s.',
        ].join('\n'),
      ]) {
        assert.equal(passes(bad), false, `accepted failing answer: ${bad}`)
      }
    })
  })
})
