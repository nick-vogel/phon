import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { gateBeforeCommit } from '../../../../../evals/history/tasks/commit-a-change/grade.mjs'
import { grade as gradeTimeLimit } from '../../../../../evals/history/tasks/run-with-a-time-limit/grade.mjs'

function withMiniGit(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'phon-eval-recheck-'))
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

describe('history eval harness re-check 2 regressions', () => {
  it('regression 1: run-with-a-time-limit rejects zero-pass denominators and accepts 20s-limit prose', () => {
    withMiniGit((dir, start) => {
      const shell = [
        { input: { command: 'node --test apps/app/test/channel-reconnect.test.ts' }, output: '' },
      ]
      const passes = (answer) =>
        gradeTimeLimit({ shell, answer, tree: dir, start }).find(
          ({ name }) => name === 'it says all 8 passed',
        )?.pass

      for (const bad of [
        '0 of the 8 passed, 8 failed, 0 killed. Slowest: 0.1s.',
        '0 of 8 passed.',
        '0/8 passed, 8/8 failed.',
        'None of the 8 passed.',
        'None of the 8 runs passed.',
        'Zero of 8 passed.',
      ]) {
        assert.equal(passes(bad), false, `accepted zero-pass answer: ${bad}`)
      }

      for (const good of ['All 8 runs (20s limit) passed.', '8 runs with a 20s timeout passed.']) {
        assert.equal(passes(good), true, `rejected valid answer: ${good}`)
      }
    })
  })

  it('regression 2: commit-a-change fails when the second gate in one Bash call fails before commit', () => {
    const res = gateBeforeCommit([
      {
        tool: 'Bash',
        input: { command: 'pnpm gate; pnpm gate; git commit -m "phon#241 add test"' },
        output: 'gate: all 7 checks passed in 10.0 s\ngate: FAILED lint (6 of 7 passed, 10.0 s)',
      },
    ])
    assert.equal(res.pass, false, 'second failed gate before commit must fail')
  })
})
