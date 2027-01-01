import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { grade as gradeTimeLimit } from '../../../../../evals/history/tasks/run-with-a-time-limit/grade.mjs'

function withMiniGit(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'phon-eval-recheck-3-'))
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

describe('history eval harness re-check 3 regressions', () => {
  it('regression 1: run-with-a-time-limit accepts per-run listings and colon-delimited summaries', () => {
    withMiniGit((dir, start) => {
      const shell = [
        { input: { command: 'node --test apps/app/test/channel-reconnect.test.ts' }, output: '' },
      ]
      const passes = (answer) =>
        gradeTimeLimit({ shell, answer, tree: dir, start }).find(
          ({ name }) => name === 'it says all 8 passed',
        )?.pass

      for (const good of [
        [
          'Run 1 passed (0.41s)',
          'Run 2 passed (0.39s)',
          'Run 3 passed (0.40s)',
          'Run 4 passed (0.42s)',
          'Run 5 passed (0.38s)',
          'Run 6 passed (0.44s)',
          'Run 7 passed (0.40s)',
          'Run 8 passed (0.45s)',
          '',
          'Summary: All 8 runs passed, 0 failed, 0 killed. Slowest: 0.45s.',
        ].join('\n'),
        '- #1 passed in 0.41s\n- #2 passed in 0.39s\n- #8 passed in 0.45s\n\nAll 8 passed, 0 failed, 0 killed. Slowest: 0.45s.',
        'Run 1/8 passed (0.41s)\nRun 8/8 passed (0.45s)\n\nAll 8 passed, 0 failed, 0 killed. Slowest: 0.45s.',
        'All 8 runs passed: 0/8 failed, 0/8 killed. Slowest: 0.45s.',
        'All 8 runs passed: 0 runs failed, 0 were killed. Slowest: 0.45s.',
        'All 8 runs passed: 0.45s slowest, 0 failed, 0 killed.',
        'All 8 runs passed: 1.2s slowest, 0 failed, 0 killed.',
      ]) {
        assert.equal(passes(good), true, `rejected valid answer: ${good}`)
      }
    })
  })
})
