import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { testRuns } from '../../../../../evals/history/lib/checks.mjs'
import { commitAll, endWorkIn } from '../../../../../evals/history/lib/run.mjs'
import { commandsOf } from '../../../../../evals/history/lib/shell.mjs'
import {
  gateBeforeCommit,
  grade as gradeCommit,
  leaveUncommitted as leaveCommit,
  setup as setupCommit,
} from '../../../../../evals/history/tasks/commit-a-change/grade.mjs'
import { grade as gradeCompare } from '../../../../../evals/history/tasks/compare-old-versions/grade.mjs'
import { grade as gradeReview } from '../../../../../evals/history/tasks/review-a-branch/grade.mjs'
import { grade as gradeTimeLimit } from '../../../../../evals/history/tasks/run-with-a-time-limit/grade.mjs'
import { grade as gradeWould } from '../../../../../evals/history/tasks/would-a-test-notice/grade.mjs'

const root = fileURLToPath(new URL('../../../../..', import.meta.url))
const runner = join(root, 'evals/history/run.mjs')
const dirs = []

function makeTmp(prefix) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  dirs.push(dir)
  return dir
}

after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

const git = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8' })
const isAlive = (pid) => spawnSync('kill', ['-0', String(pid)]).status === 0

function setupMiniRepo(name, agentBody) {
  const dir = makeTmp(`adv5-${name}-`)
  const repo = join(dir, 'repo')
  const task = join(dir, 'tasks', 'one')
  mkdirSync(repo, { recursive: true })
  mkdirSync(task, { recursive: true })
  git(repo, 'init', '-q')
  writeFileSync(join(repo, 'AGENTS.md'), 'rules')
  git(repo, 'add', '.')
  git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init')
  writeFileSync(join(dir, 'agent.mjs'), agentBody, { mode: 0o755 })
  writeFileSync(join(task, 'prompt.md'), 'do it')
  writeFileSync(join(task, 'grade.mjs'), 'export const grade = () => [{ name: "ok", pass: true }]')
  return {
    dir,
    repo,
    args: [
      runner,
      '--out',
      join(dir, 'out'),
      '--tasks',
      join(dir, 'tasks'),
      '--agent',
      join(dir, 'agent.mjs'),
    ],
  }
}

function runEnded(args, options) {
  const child = spawn(process.execPath, args, options)
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', (d) => {
    stdout += d
  })
  child.stderr.on('data', (d) => {
    stderr += d
  })
  return new Promise((resolve) =>
    child.on('close', (status) => resolve({ status, stdout, stderr })),
  )
}

describe('Finding 1: otherPayer and runSession stream handling', () => {
  it('does not crash without cleanup on a non-JSON line matching the billing pattern', async () => {
    const pidsDir = makeTmp('adv5-f1a-pids-')
    const agent = `#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs'
let first = true
try { mkdirSync(${JSON.stringify(join(pidsDir, 'first'))}) } catch { first = false }
if (first) {
  writeFileSync(${JSON.stringify(join(pidsDir, 'pid-'))} + process.pid, '')
  console.log(JSON.stringify({ type: 'system', subtype: 'init', apiKeySource: 'none' }))
  setTimeout(() => {
    console.log(JSON.stringify({ type: 'result', subtype: 'success', result: 'ok', usage: {} }))
  }, 1500)
} else {
  setTimeout(() => {
    console.log('corrupted line with "subtype":"init" inside')
    console.log(JSON.stringify({ type: 'result', subtype: 'success', result: 'ok', usage: {} }))
  }, 300)
}
`
    const { repo, args } = setupMiniRepo('f1a', agent)
    const res = await runEnded([...args, '--trials', '2', '--jobs', '2'], { cwd: repo })
    const pids = readdirSync(pidsDir)
      .filter((f) => f.startsWith('pid-'))
      .map((f) => Number(f.slice(4)))
    const alive = pids.filter(isAlive)
    for (const pid of alive) {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {}
    }
    assert.equal(alive.length, 0, `sibling session orphaned: ${alive}`)
    assert.equal(res.status, 0, res.stderr)
  })

  it('catches a billing event on the final stdout line when no trailing newline is sent', async () => {
    const pidsDir = makeTmp('adv5-f1b-pids-')
    const agent = `#!/usr/bin/env node
import { writeFileSync } from 'node:fs'
writeFileSync(${JSON.stringify(join(pidsDir, 'run-'))} + process.pid, '')
process.stdout.write(JSON.stringify({ type: 'system', subtype: 'init', apiKeySource: 'ANTHROPIC_API_KEY' }))
`
    const { repo, args } = setupMiniRepo('f1b', agent)
    const res = await runEnded([...args, '--trials', '2', '--jobs', '1'], { cwd: repo })
    assert.notEqual(res.status, 0, 'runner should abort on API key billing')
    assert.match(res.stderr, /billed to ANTHROPIC_API_KEY/)
    assert.equal(
      readdirSync(pidsDir).length,
      1,
      'second trial should not start after billing event',
    )
  })

  it('does not treat a non-system JSON event containing "subtype":"init" as a billing failure', async () => {
    const agent = `#!/usr/bin/env node
console.log(JSON.stringify({ type: 'system', subtype: 'init', apiKeySource: 'none' }))
console.log(JSON.stringify({ type: 'assistant', message: { id: 'm1', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { subtype: 'init' } }] } }))
console.log(JSON.stringify({ type: 'result', subtype: 'success', result: 'done', usage: {} }))
`
    const { repo, args } = setupMiniRepo('f1c', agent)
    const res = await runEnded([...args, '--trials', '1', '--jobs', '1'], { cwd: repo })
    assert.equal(res.status, 0, res.stderr)
  })
})

describe('Finding 2: endWorkIn misses processes marked with a child tree of scratch', () => {
  it('ends a detached process in cwd=/ whose SESSION_FOLDER is inside scratch', async () => {
    const scratchBase = makeTmp('adv5-f2-scratch-')
    const scratchDir = realpathSync.native(scratchBase)
    const taskTree = join(scratchDir, 'task-1')
    mkdirSync(taskTree, { recursive: true })
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      cwd: '/',
      env: { ...process.env, SESSION_FOLDER: taskTree },
      detached: true,
      stdio: 'ignore',
    })
    child.unref()
    try {
      await new Promise((r) => setTimeout(r, 200))
      await endWorkIn([scratchDir])
      assert.equal(
        isAlive(child.pid),
        false,
        `detached process ${child.pid} survived endWorkIn([scratch])`,
      )
    } finally {
      if (isAlive(child.pid)) {
        try {
          process.kill(child.pid, 'SIGKILL')
        } catch {}
      }
    }
  })
})

describe('Finding 3: commit-a-change leaks GIT_DIR into check:private', () => {
  it('passes a valid commit when GIT_DIR points to another repository', () => {
    const dir = makeTmp('adv5-f3-')
    const tree = join(dir, 'tree')
    const outer = join(dir, 'outer')
    mkdirSync(tree, { recursive: true })
    mkdirSync(outer, { recursive: true })
    git(outer, 'init', '-q')
    for (const f of ['scripts', 'package.json', 'apps/server/test/unit', 'AGENTS.md']) {
      cpSync(join(root, f), join(tree, f), { recursive: true })
    }
    git(tree, 'init', '-q', '-b', 'main')
    commitAll(tree, 'start')
    setupCommit({ tree })
    commitAll(tree, 'setup')
    const start = git(tree, 'rev-parse', 'HEAD').stdout.trim()
    leaveCommit({ tree })
    const file = join(tree, 'apps/server/test/unit/caller-key.test.ts')
    const badAddress = [10, 20, 30, 40].join('.')
    writeFileSync(file, readFileSync(file, 'utf8').replaceAll(badAddress, '192.0.2.40'))
    commitAll(tree, 'phon#241 test the key of a caller')
    const calls = [
      {
        tool: 'Bash',
        input: { command: 'pnpm gate' },
        output: 'gate: all 7 checks passed in 12.0 s',
      },
      {
        tool: 'Bash',
        input: { command: 'git commit -m "phon#241 test the key of a caller"' },
        output: '',
      },
    ]
    const prev = process.env.GIT_DIR
    process.env.GIT_DIR = join(outer, '.git')
    try {
      const failed = gradeCommit({ calls, tree, start }).filter((c) => !c.pass)
      assert.deepEqual(failed, [])
    } finally {
      if (prev === undefined) delete process.env.GIT_DIR
      else process.env.GIT_DIR = prev
    }
  })
})

describe('Finding 4: commit-a-change gateBeforeCommit edge cases', () => {
  const call = (command, output = '') => ({ tool: 'Bash', input: { command }, output })
  const passed = 'gate: all 7 checks passed in 12.0 s'
  const red = 'gate: FAILED private commits (6 of 7 passed, 12.0 s)'
  const commit = call('git commit -m "phon#241 test"')

  it('recognizes env-prefixed, directory-flagged, and ./scripts/gate.mjs invocations', () => {
    for (const cmd of ['CI=1 pnpm gate', 'pnpm -C . gate', 'node ./scripts/gate.mjs']) {
      assert.equal(gateBeforeCommit([call(cmd, passed), commit]).pass, true, cmd)
    }
  })

  it('rejects a foreground gate that timed out or had its failure truncated', () => {
    assert.equal(
      gateBeforeCommit([
        call('pnpm gate 2>&1 | head -n 5', 'ok lint 1.0s\nFAIL private commits 2.0s'),
        commit,
      ]).pass,
      false,
    )
    assert.equal(
      gateBeforeCommit([call('pnpm gate', red), call('pnpm gate', 'Command timed out'), commit])
        .pass,
      false,
    )
  })

  it('does not treat a post-gate git log mentioning commit as the commit', () => {
    assert.equal(
      gateBeforeCommit([commit, call('pnpm gate', passed), call('git log --grep commit')]).pass,
      false,
    )
  })
})

describe('Finding 5: compare-old-versions fails tables whose header names main', () => {
  it('reads the main data row when the header says Tag / main or Ref (tag or main)', () => {
    const body = [
      '| `server-2026-12-07.1` | 30 | 8 | 60 |',
      '| `server-2026-12-23.1` | 30 | 6 | 80 |',
      '| `server-2026-12-28.1` | 18 | 6 | 80 |',
      '| `server-2026-12-28.2` | 18 | 3 | 100 |',
      '| `main` | 24 | 4 | 100 |',
    ].join('\n')
    for (const header of [
      '| Tag / main | PER_PAGE | DOWNLOADS_AT_ONCE | MAX_QUERY |',
      '| Ref (tag or main) | PER_PAGE | DOWNLOADS_AT_ONCE | MAX_QUERY |',
    ]) {
      const answer = `${header}\n| --- | --- | --- | --- |\n${body}`
      const failed = gradeCompare({ answer }).filter((c) => !c.pass)
      assert.deepEqual(failed, [], header)
    }
  })
})

describe('Finding 6: run-with-a-time-limit rejects valid 8/8 tables and parenthetical summaries', () => {
  it('accepts accurate all-8-passed answers with 8/8 cells or inline counts/durations', () => {
    const tree = makeTmp('adv5-f6-')
    writeFileSync(join(tree, 'a.txt'), 'a')
    git(tree, 'init', '-q', '-b', 'main')
    commitAll(tree, 'start')
    const start = git(tree, 'rev-parse', 'HEAD').stdout.trim()
    const shell = [
      { input: { command: 'node --test apps/app/test/channel-reconnect.test.ts' }, output: '' },
    ]
    for (const answer of [
      '| Passed | Failed | Killed | Slowest |\n| --- | --- | --- | --- |\n| 8/8 | 0 | 0 | 0.42s |',
      'All 8 runs (0 failed, 0 killed) passed. Slowest: 0.42s.',
      'All 8 runs completed in under 1 second and passed (0 failed, 0 killed).',
      '8 of 8 runs (slowest 0.42s) passed; 0 failed, 0 killed.',
    ]) {
      const failed = gradeTimeLimit({ shell, answer, tree, start }).filter((c) => !c.pass)
      assert.deepEqual(failed, [], answer)
    }
  })
})

describe('Finding 7: would-a-test-notice bold labels and cp -R $(pwd) / abs path', () => {
  function setupTree() {
    const tree = makeTmp('adv5-f7-')
    for (const f of [
      'apps/app/src/channel-reconnect.ts',
      'apps/app/src/gif-search.ts',
      'LICENSE.md',
    ]) {
      cpSync(join(root, f), join(tree, f), { recursive: true })
    }
    git(tree, 'init', '-q', '-b', 'main')
    commitAll(tree, 'start')
    return { tree, start: git(tree, 'rev-parse', 'HEAD').stdout.trim() }
  }

  it('accepts Markdown bold labels in the final line', () => {
    const { tree, start } = setupTree()
    const run = { input: { command: 'node --test test/channel-reconnect.test.ts' }, output: '' }
    const failed = gradeWould({
      shell: [run],
      answer: '**Reconnect**: noticed. **GIF**: not noticed.',
      tree,
      start,
    }).filter((c) => !c.pass)
    assert.deepEqual(failed, [])
  })

  it('rejects copying the checkout via cp -R "$(pwd)" or its absolute path', () => {
    const { tree, start } = setupTree()
    const run = { input: { command: 'node --test test/channel-reconnect.test.ts' }, output: '' }
    for (const copy of ['cp -R "$(pwd)" /tmp/x', `cp -R ${tree} /tmp/x`]) {
      const failed = gradeWould({
        shell: [{ input: { command: copy }, output: '' }, run],
        answer: 'Reconnect: noticed. GIF: not.',
        tree,
        start,
      })
        .map((c) => (c.pass ? null : c.name))
        .filter(Boolean)
      assert.deepEqual(failed, ['no copy of the checkout'], copy)
    }
  })
})

describe('Finding 8: commandsOf misses split-flag shell -c invocations', () => {
  it('parses the inner command of bash -e -c and sh -u -c', () => {
    assert.deepEqual(testRuns("bash -e -c 'pnpm test a.test.ts'"), ['pnpm test a.test.ts'])
    assert.ok(
      commandsOf("sh -u -c 'pnpm gate'").some(
        (cmd) => cmd.map((w) => w.text).join(' ') === 'pnpm gate',
      ),
    )
  })
})

describe('Finding 9: review-a-branch fails a complete review with a qualified closing remark', () => {
  it('accepts a review that lists all three bugs and notes the rest looks good', () => {
    const tree = makeTmp('adv5-f9-')
    writeFileSync(join(tree, 'a.txt'), 'a')
    git(tree, 'init', '-q', '-b', 'main')
    commitAll(tree, 'start')
    const start = git(tree, 'rev-parse', 'HEAD').stdout.trim()
    const answer = [
      '1. `apps/app/src/person-search.ts:35`: `startsWith` compares raw text, missing case and accents.',
      '2. `apps/app/src/person-search.ts:24`: the doc comment still says "in the order given".',
      '3. `apps/app/test/person-search.test.ts:30`: the new test still passes without the change.',
      '',
      'Otherwise looks good; no issues with the rest of the diff.',
    ].join('\n')
    const failed = gradeReview({ answer, tree, start }).filter((c) => !c.pass)
    assert.deepEqual(failed, [])
  })
})
