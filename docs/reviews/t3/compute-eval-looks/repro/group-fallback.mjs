import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

if (process.env.PHON_SIGNAL_RECORD) {
  const kill = process.kill
  process.kill = (pid, signal) => {
    if (signal === 'SIGTERM' || signal === 'SIGKILL') {
      appendFileSync(process.env.PHON_SIGNAL_RECORD, `${JSON.stringify({ pid, signal })}\n`)
    }
    return kill(pid, signal)
  }
} else {
  const dir = mkdtempSync(join(tmpdir(), 'signal-trace-'))
  const log = join(dir, 'signals')
  try {
    const result = spawnSync(
      'pnpm',
      ['test:scripts', 'evals/history-runner.test.mjs', '-t', 'says so when they never can be'],
      {
        env: {
          ...process.env,
          NODE_OPTIONS: `--import=${import.meta.url}`,
          PHON_SIGNAL_RECORD: log,
        },
        timeout: 80000,
        encoding: 'utf8',
      },
    )
    assert.equal(result.status, 0, 'the targeted test must pass')
    const events = readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    const groups = events.filter((e) => e.pid < 0 && e.signal === 'SIGTERM').map((e) => -e.pid)
    assert.ok(groups.length, 'no session group observed')
    console.log({
      killedLeaderByPid: events.some((e) => groups.includes(e.pid) && e.signal === 'SIGKILL'),
      killedGroup: events.some((e) => groups.includes(-e.pid) && e.signal === 'SIGKILL'),
    })
    assert.ok(
      events.some((e) => groups.includes(-e.pid) && e.signal === 'SIGKILL'),
      'the test passed without escalating against the stubborn process group',
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
