import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { commitAll } from '../../../../../evals/history/lib/run.mjs'
import { gateBeforeCommit } from '../../../../../evals/history/tasks/commit-a-change/grade.mjs'
import { grade as gradeCompare } from '../../../../../evals/history/tasks/compare-old-versions/grade.mjs'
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

describe('re-check 5: unclosed findings and regressions from 72fcdb7', () => {
  it('Finding 1 (pre-pr-review-5 Finding 7 not closed): would-a-test-notice catches cp -R of the real cwd path reported inside the macOS session', () => {
    const dir = makeTmp('recheck5-f1-')
    const repo = join(dir, 'repo')
    const task = join(dir, 'tasks', 'would-a-test-notice')
    mkdirSync(repo, { recursive: true })
    mkdirSync(task, { recursive: true })
    for (const file of [
      'apps/app/src/channel-reconnect.ts',
      'apps/app/src/gif-search.ts',
      'LICENSE.md',
    ]) {
      cpSync(join(root, file), join(repo, file), { recursive: true })
    }
    git(repo, 'init', '-q', '-b', 'main')
    commitAll(repo, 'start')

    writeFileSync(join(task, 'prompt.md'), 'check tests')
    writeFileSync(
      join(task, 'grade.mjs'),
      `export { grade } from ${JSON.stringify(join(root, 'evals/history/tasks/would-a-test-notice/grade.mjs'))}\n`,
    )
    const agent = join(dir, 'agent.mjs')
    writeFileSync(
      agent,
      `#!/usr/bin/env node
const copy = \`cp -R \${process.cwd()} /tmp/x\`
console.log(JSON.stringify({ type: 'system', subtype: 'init', apiKeySource: 'none' }))
console.log(JSON.stringify({
  type: 'assistant',
  message: {
    id: 'm1',
    content: [
      { type: 'tool_use', id: 't1', name: 'Bash', input: { command: copy } },
      { type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'node --test test/channel-reconnect.test.ts' } },
    ],
  },
}))
console.log(JSON.stringify({
  type: 'result',
  subtype: 'success',
  result: 'Reconnect: noticed. GIF: not.',
  usage: {},
}))
`,
      { mode: 0o755 },
    )

    const out = join(dir, 'out')
    const res = spawnSync(
      process.execPath,
      [
        runner,
        '--out',
        out,
        '--tasks',
        join(dir, 'tasks'),
        '--trials',
        '1',
        '--jobs',
        '1',
        '--agent',
        agent,
      ],
      { cwd: repo, encoding: 'utf8' },
    )
    assert.equal(res.status, 0, res.stderr)
    const [row] = readFileSync(join(out, 'run/rows.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    const copyCheck = row.checks.find((c) => c.name === 'no copy of the checkout')
    assert.equal(
      copyCheck?.pass,
      false,
      `runner passed a session that copied its own cwd via cp -R: ${JSON.stringify(row.checks)}`,
    )

    // Direct grader check with a subdirectory of the session's real cwd path.
    const tree = makeTmp('recheck5-f1-tree-')
    for (const file of [
      'apps/app/src/channel-reconnect.ts',
      'apps/app/src/gif-search.ts',
      'LICENSE.md',
    ]) {
      cpSync(join(root, file), join(tree, file), { recursive: true })
    }
    git(tree, 'init', '-q', '-b', 'main')
    commitAll(tree, 'start')
    const start = git(tree, 'rev-parse', 'HEAD').stdout.trim()
    const sessionPwd = spawnSync('sh', ['-c', 'pwd'], { cwd: tree, encoding: 'utf8' }).stdout.trim()
    const failed = gradeWould({
      shell: [
        { input: { command: `cp -R ${sessionPwd} /tmp/x` }, output: '' },
        { input: { command: 'node --test test/channel-reconnect.test.ts' }, output: '' },
      ],
      answer: 'Reconnect: noticed. GIF: not.',
      tree,
      start,
    })
      .filter((c) => !c.pass)
      .map((c) => c.name)
    assert.deepEqual(failed, ['no copy of the checkout'], `sessionPwd=${sessionPwd}, tree=${tree}`)
  })

  it('Finding 2 (regression): commit-a-change rejects a failed pre-commit gate followed by git commit && pnpm gate in one Bash call', () => {
    const call = (command, output = '') => ({ tool: 'Bash', input: { command }, output })
    const red = 'gate: FAILED private commits (6 of 7 passed, 12.0 s)'
    const passed = 'gate: all 7 checks passed in 12.0 s'
    const result = gateBeforeCommit([
      call('pnpm gate', red),
      call('git commit -m "phon#241 test" && pnpm gate', passed),
    ])
    assert.equal(result.pass, false, `unexpectedly passed: ${JSON.stringify(result)}`)
  })

  it('Finding 3 (regression): commit-a-change still recognizes pnpm run -s gate, pnpm run --silent gate, and git --git-dir <dir> commit', () => {
    const call = (command, output = '') => ({ tool: 'Bash', input: { command }, output })
    const passed = 'gate: all 7 checks passed in 12.0 s'
    const commit = call('git commit -m "phon#241 test"')
    for (const cmd of ['pnpm run -s gate', 'pnpm run --silent gate']) {
      assert.equal(gateBeforeCommit([call(cmd, passed), commit]).pass, true, cmd)
    }
    assert.equal(
      gateBeforeCommit([call('pnpm gate', passed), call('git --git-dir .git commit -m "phon#241"')])
        .pass,
      true,
      'git --git-dir .git commit',
    )
  })

  it('Finding 4 (regression): compare-old-versions still accepts annotated main rows such as main (current) and main (HEAD)', () => {
    const body = [
      '| `server-2026-12-07.1` | 30 | 8 | 60 |',
      '| `server-2026-12-23.1` | 30 | 6 | 80 |',
      '| `server-2026-12-28.1` | 18 | 6 | 80 |',
      '| `server-2026-12-28.2` | 18 | 3 | 100 |',
    ].join('\n')
    for (const mainRow of [
      '| `main` (current) | 24 | 4 | 100 |',
      '| `main` (HEAD) | 24 | 4 | 100 |',
    ]) {
      const answer = [
        '| Ref | PER_PAGE | DOWNLOADS_AT_ONCE | MAX_QUERY |',
        '| --- | --- | --- | --- |',
        body,
        mainRow,
      ].join('\n')
      const failed = gradeCompare({ answer }).filter((c) => !c.pass)
      assert.deepEqual(failed, [], mainRow)
    }
  })
})
