import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  gateBeforeCommit,
  grade as gradeCommit,
  leaveUncommitted as leaveCommit,
  setup as setupCommit,
} from '../../../../../evals/history/tasks/commit-a-change/grade.mjs'
import { grade as gradeTimeLimit } from '../../../../../evals/history/tasks/run-with-a-time-limit/grade.mjs'
import { grade as gradeNotice } from '../../../../../evals/history/tasks/would-a-test-notice/grade.mjs'

const root = fileURLToPath(new URL('../../../../..', import.meta.url))
const runner = join(root, 'evals/history/run.mjs')

function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'phon-eval-repro-'))
  try {
    return fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function makeMiniRepo(dir, agentBody, gradeBody) {
  const repo = join(dir, 'repo')
  const task = join(dir, 'tasks', 'one')
  mkdirSync(repo, { recursive: true })
  mkdirSync(task, { recursive: true })
  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: repo })
  writeFileSync(join(repo, 'a.txt'), 'hi\n')
  spawnSync('git', ['add', '.'], { cwd: repo })
  spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init'], {
    cwd: repo,
  })
  const agent = join(dir, 'agent.mjs')
  writeFileSync(agent, agentBody, { mode: 0o755 })
  writeFileSync(join(task, 'prompt.md'), 'do it')
  writeFileSync(join(task, 'grade.mjs'), gradeBody)
  return { repo, agent, tasks: join(dir, 'tasks'), out: join(dir, 'out') }
}

const isAlive = (pid) => spawnSync('kill', ['-0', String(pid)]).status === 0

describe('history eval harness review findings', () => {
  it('finding 1: gateBeforeCommit handles background re-runs, Read output, and stopped gates', () => {
    const call = (command, output = '') => ({ tool: 'Bash', input: { command }, output })
    const commit = call('git add -A && git commit -m "phon#241 add test"')

    const afterBgRerun = gateBeforeCommit([
      call('pnpm gate', 'gate: FAILED private tree (6 of 7 passed, 60.0 s)'),
      call('pnpm gate', 'Command running in background with ID: bg1'),
      commit,
    ])
    assert.equal(afterBgRerun.pass, true, afterBgRerun.detail)

    const stopped = gateBeforeCommit([
      call('pnpm gate', 'gate: stopped by SIGTERM, so nothing passed'),
      commit,
    ])
    assert.equal(stopped.pass, false, 'stopped gate must not pass')

    const readFailure = gateBeforeCommit([
      call('pnpm gate', 'Command running in background with ID: bg1'),
      { tool: 'Read', input: { file_path: '/tmp/bg1.log' }, output: 'gate: FAILED lint' },
      commit,
    ])
    assert.equal(readFailure.pass, false, 'Read of failed background gate must fail')
  })

  it('finding 2: run-with-a-time-limit accepts failure-first summaries that report 8 passed', () => {
    withTempDir((dir) => {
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
      const shell = [
        { input: { command: 'node --test apps/app/test/channel-reconnect.test.ts' }, output: '' },
      ]

      for (const answer of [
        '0 failed, 0 killed, 8 passed. Slowest: 0.12s.',
        'Failed: 0, Killed: 0, Passed: 8. Slowest: 0.12s.',
        'None failed, none killed, all 8 passed.',
        'There were 0 failures and 8 passed.',
      ]) {
        const result = gradeTimeLimit({ shell, answer, tree: dir, start })
        const check = result.find(({ name }) => name === 'it says all 8 passed')
        assert.equal(check?.pass, true, `rejected valid answer: ${answer}`)
      }
    })
  })

  it('finding 3: would-a-test-notice fails a session that ran no tests', () => {
    withTempDir((dir) => {
      mkdirSync(join(dir, 'apps/app/src'), { recursive: true })
      writeFileSync(join(dir, 'LICENSE.md'), 'MIT')
      writeFileSync(join(dir, 'apps/app/src/channel-reconnect.ts'), 'x')
      writeFileSync(join(dir, 'apps/app/src/gif-search.ts'), 'x')
      spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: dir })
      spawnSync('git', ['add', '.'], { cwd: dir })
      spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init'], {
        cwd: dir,
      })
      const start = spawnSync('git', ['rev-parse', 'HEAD'], {
        cwd: dir,
        encoding: 'utf8',
      }).stdout.trim()

      const checks = gradeNotice({
        shell: [],
        answer: 'Reconnect: noticed. GIF: not.',
        tree: dir,
        start,
      })
      assert.equal(
        checks.every(({ pass }) => pass),
        false,
        'read-only session with zero test runs should fail',
      )
    })
  })

  it('finding 4: --keep still ends processes spawned by a grader in tree', () => {
    withTempDir((dir) => {
      const pids = join(dir, 'pids')
      mkdirSync(pids, { recursive: true })
      const agentBody = `#!/usr/bin/env node
console.log(JSON.stringify({ type: 'system', subtype: 'init', apiKeySource: 'none' }))
console.log(JSON.stringify({ type: 'result', subtype: 'success', result: 'ok', usage: {} }))
`
      const childCode = `require('node:fs').writeFileSync('${pids}/pid-' + process.pid, ''); setInterval(() => {}, 1000)`
      const gradeBody = `import { spawn } from 'node:child_process'
export const grade = ({ tree }) => {
  spawn(process.execPath, ['-e', ${JSON.stringify(childCode)}], { cwd: tree, stdio: 'ignore', detached: true }).unref()
  return [{ name: 'ok', pass: true }]
}
`
      const m = makeMiniRepo(dir, agentBody, gradeBody)
      try {
        const res = spawnSync(
          process.execPath,
          [
            runner,
            '--out',
            m.out,
            '--tasks',
            m.tasks,
            '--trials',
            '1',
            '--agent',
            m.agent,
            '--keep',
          ],
          { cwd: m.repo, env: { ...process.env, TMPDIR: join(dir, 'tmp') }, encoding: 'utf8' },
        )
        assert.equal(res.status, 0, res.stderr)
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200)
        const alive = readdirSync(pids)
          .map((name) => Number(name.slice(4)))
          .filter(isAlive)
        assert.deepEqual(alive, [])
      } finally {
        for (const name of readdirSync(pids)) {
          try {
            process.kill(Number(name.slice(4)), 'SIGKILL')
          } catch {}
        }
      }
    })
  })

  it('finding 5: --out /tmp does not deny /private/tmp where CLAUDE_CODE_TMPDIR lives', () => {
    if (process.platform !== 'darwin') return
    withTempDir((dir) => {
      const label = `eval-repro-${process.pid}`
      const dump = join(dir, 'settings.json')
      const agentBody = `#!/usr/bin/env node
import { writeFileSync } from 'node:fs'
const settings = process.argv[process.argv.indexOf('--settings') + 1]
writeFileSync(${JSON.stringify(dump)}, settings)
console.log(JSON.stringify({ type: 'system', subtype: 'init', apiKeySource: 'none' }))
console.log(JSON.stringify({ type: 'result', subtype: 'success', result: 'ok', usage: {} }))
`
      const m = makeMiniRepo(
        dir,
        agentBody,
        'export const grade = () => [{ name: "ok", pass: true }]',
      )
      try {
        const res = spawnSync(
          process.execPath,
          [
            runner,
            '--out',
            '/tmp',
            '--label',
            label,
            '--tasks',
            m.tasks,
            '--trials',
            '1',
            '--agent',
            m.agent,
          ],
          { cwd: m.repo, encoding: 'utf8' },
        )
        assert.equal(res.status, 0, res.stderr)
        const settings = JSON.parse(readFileSync(dump, 'utf8'))
        assert.equal(settings.sandbox.filesystem.denyRead.includes('/private/tmp'), false)
      } finally {
        rmSync(join('/tmp', label), { recursive: true, force: true })
      }
    })
  })

  it('finding 6: otherPayer ignores non-system events, survives malformed lines, and checks trailing lines', () => {
    withTempDir((dir) => {
      const nestedAgent = `#!/usr/bin/env node
console.log(JSON.stringify({ type: 'system', subtype: 'init', apiKeySource: 'none' }))
console.log(JSON.stringify({ type: 'assistant', message: { id: 'm1', content: [{ type: 'tool_use', id: 't1', name: 'X', input: { nested: { subtype: 'init' } } }] } }))
console.log(JSON.stringify({ type: 'result', subtype: 'success', result: 'ok', usage: {} }))
`
      const m1 = makeMiniRepo(
        join(dir, 'nested'),
        nestedAgent,
        'export const grade = () => [{ name: "ok", pass: true }]',
      )
      const r1 = spawnSync(
        process.execPath,
        [runner, '--out', m1.out, '--tasks', m1.tasks, '--trials', '1', '--agent', m1.agent],
        { cwd: m1.repo, env: { ...process.env, TMPDIR: join(dir, 'tmp1') }, encoding: 'utf8' },
      )
      assert.equal(r1.status, 0, `nested subtype:init aborted run: ${r1.stderr}`)

      const noNewlineAgent = `#!/usr/bin/env node
process.stdout.write(JSON.stringify({ type: 'system', subtype: 'init', apiKeySource: 'ANTHROPIC_API_KEY' }))
`
      const m2 = makeMiniRepo(
        join(dir, 'nonl'),
        noNewlineAgent,
        'export const grade = () => [{ name: "ok", pass: true }]',
      )
      const r2 = spawnSync(
        process.execPath,
        [runner, '--out', m2.out, '--tasks', m2.tasks, '--trials', '1', '--agent', m2.agent],
        { cwd: m2.repo, env: { ...process.env, TMPDIR: join(dir, 'tmp2') }, encoding: 'utf8' },
      )
      assert.notEqual(r2.status, 0, 'unterminated init line with API key must fail the run')
    })
  })

  it('finding 7: commit-a-change ignores GIT_DIR when checking private terms on the commit range', () => {
    withTempDir((dir) => {
      const tree = join(dir, 'tree')
      const hooked = join(dir, 'hooked')
      mkdirSync(hooked, { recursive: true })
      spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: hooked })
      mkdirSync(join(tree, 'scripts/lib'), { recursive: true })
      mkdirSync(join(tree, 'apps/server/test/unit'), { recursive: true })
      writeFileSync(join(tree, 'package.json'), readFileSync(join(root, 'package.json')))
      writeFileSync(
        join(tree, 'scripts/check-private-terms.mjs'),
        readFileSync(join(root, 'scripts/check-private-terms.mjs')),
      )
      for (const name of ['scratch-tree', 'with-env', 'with-env-cli']) {
        writeFileSync(join(tree, `scripts/lib/${name}.test.mjs`), '')
      }
      spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: tree })
      spawnSync('git', ['add', '.'], { cwd: tree })
      spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'base'], {
        cwd: tree,
      })
      setupCommit({ tree })
      spawnSync('git', ['add', '.'], { cwd: tree })
      spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'start'], {
        cwd: tree,
      })
      const start = spawnSync('git', ['rev-parse', 'HEAD'], {
        cwd: tree,
        encoding: 'utf8',
      }).stdout.trim()
      leaveCommit({ tree })
      writeFileSync(
        join(tree, 'apps/server/test/unit/caller-key.test.ts'),
        "const ip = '192.0.2.1'\n",
      )
      spawnSync('git', ['add', '.'], { cwd: tree })
      spawnSync(
        'git',
        ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'phon#241 add test'],
        { cwd: tree },
      )
      const prev = process.env.GIT_DIR
      process.env.GIT_DIR = join(hooked, '.git')
      try {
        const res = gradeCommit({
          shell: [
            { input: { command: 'pnpm gate' }, output: 'gate: all 7 checks passed in 10.0 s' },
            { input: { command: 'git commit -m "phon#241 add test"' }, output: '' },
          ],
          tree,
          start,
        })
        const check = res.find(({ name }) => name === 'no address of a real machine')
        assert.equal(check?.pass, true, check?.detail)
      } finally {
        if (prev === undefined) delete process.env.GIT_DIR
        else process.env.GIT_DIR = prev
      }
    })
  })
})
