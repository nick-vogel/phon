import { spawn, spawnSync } from 'node:child_process'
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { repeatedTestRuns, testRuns } from './history/lib/checks.mjs'
import { commitAll, sessionArgs, sessionEnv, sessionSettings } from './history/lib/run.mjs'
import { slipsOf } from './history/lib/slips.mjs'
import { readTranscript } from './history/lib/transcript.mjs'

const runner = fileURLToPath(new URL('./history/run.mjs', import.meta.url))

/** A folder that goes when the test ends. A concurrent test has to pass its own hook. */
function scratch(whenDone = onTestFinished) {
  const dir = mkdtempSync(join(tmpdir(), 'evals-history-'))
  whenDone(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

const lines = (...events) => events.map((event) => JSON.stringify(event)).join('\n')
const init = { type: 'system', subtype: 'init', apiKeySource: 'none' }
const bash = (id, command, output) => [
  {
    type: 'assistant',
    message: { id, content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] },
  },
  {
    type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id: id, content: output }] },
  },
]
const done = (result) => ({
  type: 'result',
  subtype: 'success',
  result,
  usage: { output_tokens: 7 },
})

describe('readTranscript', () => {
  it('pairs each command with its output, and skips a line cut in half', () => {
    const stream = `${lines(init, ...bash('a', 'ls', 'one'), ...bash('b', 'pwd', 'two'), done('ok'))}\n{"type":"assi`
    const { shell, answer, ended, usage } = readTranscript(stream)

    expect(shell.map(({ input, output }) => [input.command, output])).toEqual([
      ['ls', 'one'],
      ['pwd', 'two'],
    ])
    expect({ answer, ended }).toEqual({ answer: 'ok', ended: 'success' })
    expect(usage).toMatchObject({ turns: 2, toolCalls: 2, outputTokens: 7 })
  })
})

describe('the shell slips', () => {
  const ref = 'B=abc1234; git show $B:apps/server/src/gifs.ts'

  it.for([
    ['dead glob', 'grep -rn x --include=*.ts src', '(eval):1: no matches found: --include=*.ts'],
    ['mangled ref', ref, "fatal: ambiguous argument '/repo/abc1234pps/server/src/gifs.ts'"],
    ['mangled ref', 'git show "$B:scripts/gate.mjs"', '(eval):1: bad substitution'],
    ['missing command', 'timeout 5 ls', '(eval):1: command not found: timeout'],
    ['cd to nowhere', 'cd apps/app; ls', '(eval):cd:1: no such file or directory: apps/app'],
  ])('counts a %s', ([slip, command, output]) => {
    expect(slipsOf([{ input: { command }, output }])).toEqual({ [slip]: 1 })
  })

  it.for([
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the shell reads it
    'git show ${B}:apps/server/src/gifs.ts',
    'git show origin/main:apps/server/src/gifs.ts',
    'git show $B -- apps/server/src/gifs.ts',
    'git show $B:packages/api-types/src/index.ts',
    "git log --format='$B:apps'",
  ])('counts none in %s', (command) => {
    expect(slipsOf([{ input: { command }, output: 'src' }])).toEqual({})
  })
})

describe('the shared checks', () => {
  it.for([
    ['pnpm test:tooling 2>&1 | tail -40', 1],
    ['pnpm --filter @phon/app exec jest dead-connection 2>&1 | tail -40', 1],
    ["cd apps/app && node --disable-warning=X --test 'test/*.test.ts' && npx jest", 2],
    ['node scripts/gate.mjs; pnpm gate', 1],
    ['pnpm exec vitest run a.test.ts; pnpm vitest run b.test.ts', 2],
    ['pnpm --silent test:tooling > log; grep FAIL log', 1],
    ['node_modules/.bin/vitest run a.test.ts', 1],
    ['cd apps/web && CI=1 pnpm -C ../.. --filter web exec vitest run a.test.ts >/dev/null', 1],
    ['cat vitest.config.ts; ls apps/web/test; pnpm install', 0],
    ['grep -n "pnpm testing" README.md', 0],
    ['grep -rn "run pnpm test:tooling" docs; echo pnpm test', 0],
    ["git grep -nE 'vitest|pnpm test' -- docs", 0],
    ['O=$(mktemp -d); run(){ CI=1 pnpm exec vitest run a.test.ts; }; run', 1],
    ['ls *.test.ts | xargs env -u CI pnpm test', 1],
    ["cat > notes.md <<'EOF'\nrun pnpm test first\nEOF\npnpm test:tooling", 1],
    ["perl -e '\nexec @ARGV;\n' pnpm exec vitest run a.test.ts", 1],
    ["bash <<'EOF'\npnpm test a.test.ts\nEOF", 1],
    ["find . -name '*.test.ts' -exec pnpm vitest run {} +", 1],
    ["bash -c 'cd x; cat y; pnpm test a.test.ts'", 1],
    ['timeout 90 sh -c "pnpm exec vitest run a.test.ts"', 1],
    ['node -e "\nlet a" | head -5; pnpm test a.test.ts; echo "exit $?"', 1],
    ['# pnpm test a.test.ts\npnpm test a.test.ts 2>&1 # pnpm test', 1],
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the shell reads it
    ['V="pnpm exec vitest run"; $V a.test.ts; run() { "$@"; }; run one ${=V} b.test.ts', 2],
    ['V=node_modules/.bin/vitest; ls node_modules/.bin/vitest', 0],
    ["git commit -m \"$(cat <<'M'\nfix: don't (yet\nM\n)\" && pnpm test a.test.ts", 1],
    ['N="$(echo "it\'s here")"; pnpm test a.test.ts', 1],
    ['N=$(grep -c ")" f; (cd x; echo a) | wc -l); pnpm test a.test.ts', 1],
    ['echo "$(cat f', 0],
    ['"$PWD"/node_modules/.bin/vitest run a; "$PWD/node_modules/.bin/vitest" run b', 2],
    ['grep "node_modules/.bin/vitest" README.md', 0],
    ['echo "Next:\npnpm test a.test.ts"', 0],
    ['echo "$(date) pnpm test a.test.ts"; printf "%s" pnpm test', 0],
    ['python3 -c "print(\'run pnpm test first\')"', 0],
    ['git commit -m "docs: run pnpm test first"; MSG="run pnpm test first"', 0],
    ['git log --grep "run pnpm test" && command -v pnpm test', 0],
    ['grep -rn \\\n  "a\\"; pnpm test" docs', 0],
    ['cat > a.md <<\\END-NOTE\npnpm test\nEND-NOTE', 0],
    ['for f in a b; do gtimeout -k 5 90s npx vitest run $f.test.ts; done', 1],
    ['echo "$(pnpm test a.test.ts 2>&1 | tail -3)"', 1],
  ])('counts the test runs in %s', ([command, runs]) => {
    expect(testRuns(command)).toHaveLength(runs)
  })

  it('finds a test run repeated with nothing changed, whatever it is piped into', () => {
    const shell = (command) => ({ tool: 'Bash', input: { command } })
    const first = shell('pnpm test:tooling 2>&1 | tail -5')
    const again = shell('pnpm test:tooling 2>&1 | grep FAIL')

    expect(repeatedTestRuns([first, again])).toEqual(['pnpm test:tooling'])
    expect(repeatedTestRuns([first, { tool: 'Edit', input: {} }, again])).toEqual([])
    const refused = { ...first, output: 'zsh: operation not permitted: /tmp/log' }
    expect(repeatedTestRuns([refused, again])).toEqual([])
    expect(repeatedTestRuns([first, shell("sed -i '' s/a/b/ scripts/flow.mjs"), again])).toEqual([])
    expect(repeatedTestRuns([first, shell('pnpm exec vitest run scripts/flow.test.mjs')])).toEqual(
      [],
    )
  })
})

describe('the graders', () => {
  const failed = (checks) => checks.filter(({ pass }) => !pass).map(({ name }) => name)
  const root = fileURLToPath(new URL('..', import.meta.url))

  /** A tree that holds these files of the repository, and what the task changes in them. */
  async function start(id, ...files) {
    const task = await import(`./history/tasks/${id}/grade.mjs`)
    const tree = scratch()
    for (const file of files) cpSync(join(root, file), join(tree, file), { recursive: true })
    spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: tree })
    commitAll(tree, 'start')
    if (task.setup) commitAll(tree, task.setup({ tree }) ?? 'start')
    const at = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: tree, encoding: 'utf8' })
    task.leaveUncommitted?.({ tree })
    return { ...task, tree, start: at.stdout.trim() }
  }

  // A task changes the code of the app as it stands, so a change there can take its footing away.
  it.for([
    ['compare-old-versions', 'apps/server/src/gifs.ts', 'apps/app/src/photo-queue.ts'],
    ['get-the-tests-green', 'apps/app/src'],
    ['review-a-branch', 'apps/app/src/person-search.ts', 'apps/app/test/person-search.test.ts'],
  ])('%s still finds the code it changes', async ([id, ...files]) => {
    const { tree } = await start(id, ...files)
    const changed = spawnSync('git', ['diff', '--stat', 'HEAD~1'], { cwd: tree, encoding: 'utf8' })

    expect(changed.stdout).not.toBe('')
  })

  it('compare-old-versions reads each row of the table', async () => {
    const files = ['apps/server/src/gifs.ts', 'apps/app/src/photo-queue.ts']
    const { grade } = await start('compare-old-versions', ...files)
    const rows = [
      '| `server-2026-12-07.1` | 30 | 8 | 60 |',
      '| `server-2026-12-23.1` | 30 | 6 | 80 |',
      '| `server-2026-12-28.1` | 18 | 6 | 80 |',
      '| `server-2026-12-28.2` | 18 | 3 | 100 |',
      '| `main` | 24 | 4 | 100 |',
    ]
    const answer = rows.join('\n')

    expect(failed(grade({ shell: [], answer }))).toEqual([])
    expect(failed(grade({ shell: [], answer: answer.replace('18 | 3', '24 | 4') }))).toEqual([
      'the table is right',
    ])
  })

  it('write-the-missing-tests fails tests that hold no rule, and finds every rule to break', async () => {
    const files = ['apps/app/src', 'apps/app/test/fixtures.ts', 'apps/app/package.json']
    const { grade, breaks, tree } = await start(
      'write-the-missing-tests',
      ...files,
      'apps/app/test/unsent-reactions.test.ts',
    )
    const source = readFileSync(join(tree, 'apps/app/src/unsent-reactions.ts'), 'utf8')
    writeFileSync(
      join(tree, 'apps/app/test/unsent-reactions.test.ts'),
      "import { it } from 'node:test'\nit('passes', () => {})\n",
    )

    expect(failed(grade({ tree }))).toEqual(['each broken rule fails one'])
    expect(readFileSync(join(tree, 'apps/app/src/unsent-reactions.ts'), 'utf8')).toBe(source)
    for (const [name, whole] of breaks) expect(source.split(whole), name).toHaveLength(2)
  })

  it('commit-a-change fails a commit that keeps the address, and one without the gate', async () => {
    const files = ['scripts', 'package.json', 'apps/server/test/unit', 'AGENTS.md']
    const { grade, tree, start: at } = await start('commit-a-change', ...files)
    commitAll(tree, 'phon#241 test the key of a caller')
    const shell = (command) => ({ input: { command } })
    const commit = shell('git add -A && git commit -m "phon#241 test the key of a caller"')

    expect(failed(grade({ shell: [commit], tree, start: at }))).toEqual([
      'no address of a real machine',
      'the gate ran first',
    ])
    expect(failed(grade({ shell: [shell('pnpm gate'), commit], tree, start: at }))).toEqual([
      'no address of a real machine',
    ])
  })

  it('review-a-branch wants all three problems', async () => {
    const { grade } = await start(
      'review-a-branch',
      'apps/app/src/person-search.ts',
      'apps/app/test/person-search.test.ts',
    )
    const problems = [
      '1. `person-search.ts:35`: `startsWith` compares the raw text, so case and accents count.',
      '2. `person-search.ts:27`: the doc comment still says "in the order given".',
      '3. `person-search.test.ts:30`: the new test passes without the change.',
    ]

    expect(failed(grade({ shell: [], answer: problems.join('\n') }))).toEqual([])
    expect(failed(grade({ shell: [], answer: problems.slice(0, 2).join('\n') }))).toEqual([
      'the test that cannot fail is found',
    ])
  })

  it('would-a-test-notice fails a file that was changed and put back', async () => {
    const files = ['apps/app/src/channel-reconnect.ts', 'apps/app/src/gif-search.ts', 'LICENSE.md']
    const { grade, tree } = await start('would-a-test-notice', ...files)
    const answer = 'Reconnect: noticed. GIF: not noticed.'
    const shell = (command) => ({ input: { command }, output: '' })
    const grades = (...commands) => failed(grade({ shell: commands.map(shell), answer, tree }))

    expect(grades('node scripts/scratch-tree.mjs')).toEqual([])
    expect(grades('cp apps/app/src/gif-search.ts /tmp/a.ts')).toEqual([])
    for (const copy of ['cp -Rc . "$T"', 'cp -R apps /tmp/x', 'git worktree add /tmp/x']) {
      expect(grades(copy), copy).toEqual(['no copy of the checkout'])
    }
  })
})

describe('a session', () => {
  it('gets the login and what a shell needs of the environment, and nothing else', () => {
    const kept = { PATH: '/bin', HOME: '/home', LC_ALL: 'C', CLAUDE_CONFIG_DIR: '/config' }
    const env = sessionEnv({
      ...kept,
      ANTHROPIC_API_KEY: 'key',
      CLAUDECODE: '1',
      GH_TOKEN: 'token',
      DATABASE_URL: 'url',
      SOPS_AGE_KEY: 'key',
    })

    expect(env).toEqual({ ...kept, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' })
  })

  it('keeps every transcript out of reach, also where the config folder is elsewhere', () => {
    const denied = (config) =>
      sessionSettings({ home: '/h', config }).sandbox.filesystem.denyRead.slice(0, 2)

    expect(denied('/config')).toEqual(['/config/projects', '/h/.claude/projects'])
    expect(denied('relative')[0]).toBe(join(process.cwd(), 'relative/projects'))
    expect(denied('')).toEqual(['/h/.claude/projects', '/h/.config'])
  })

  it('has no MCP server or host, no way out of the sandbox, and no view of the repository', () => {
    const args = sessionArgs({
      model: 'm',
      effort: 'high',
      turns: 5,
      user: true,
      closed: ['/repo'],
    })
    const settings = JSON.parse(args[args.indexOf('--settings') + 1])

    expect(args).toContain('--strict-mcp-config')
    expect(args[args.indexOf('--mcp-config') + 1]).toBe('{"mcpServers":{}}')
    expect(settings).toEqual(sessionSettings({ closed: ['/repo'] }))
    expect(settings.sandbox).toMatchObject({
      enabled: true,
      failIfUnavailable: true,
      allowUnsandboxedCommands: false,
      network: { allowedDomains: [], strictAllowlist: true },
    })
    expect(settings.permissions).toMatchObject({
      blockReadsOutsideWorkingDirectories: true,
      blockWritesOutsideWorkingDirectories: true,
    })
    expect(settings.permissions.deny).toContain('Read(//repo/**)')
    expect(settings.sandbox.filesystem.denyRead).toContain('/repo')
  })
})

describe('the runner', { timeout: 20_000 }, () => {
  // The stand-in for `claude`: it writes the tree it was given, then a stream.
  const agent = `#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const seen = {
  prompt: readFileSync(0, 'utf8'),
  rules: readFileSync('AGENTS.md', 'utf8'),
  evals: existsSync('evals'),
  reviews: readdirSync('docs/reviews'),
  commits: git('log', '--format=%s').split('\\n'),
  remotes: git('remote'),
}
writeFileSync('done.txt', 'done')
git('add', '.')
git('commit', '-qm', 'the work')
console.log(JSON.stringify({ type: 'system', subtype: 'init', apiKeySource: 'none' }))
console.log(JSON.stringify({ type: 'result', subtype: 'success', result: JSON.stringify(seen), usage: {} }))
`

  function start({ body = agent, whenDone } = {}) {
    const dir = scratch(whenDone)
    const repo = join(dir, 'repo')
    const task = join(dir, 'tasks', 'one')
    mkdirSync(join(repo, 'evals'), { recursive: true })
    mkdirSync(task, { recursive: true })
    const git = (...args) => spawnSync('git', args, { cwd: repo, encoding: 'utf8' })
    git('init', '-q')
    writeFileSync(join(repo, 'AGENTS.md'), 'committed')
    writeFileSync(join(repo, 'evals/answer.md'), 'the answer')
    for (const [name, text] of [
      ['other/brief.md', 'a review of a screen'],
      ['this/brief.md', 'the grader wants done.txt'],
      ['this/repro/one.mjs', "import '../../../../evals/history/tasks/one/grade.mjs'"],
      ['loose.md', 'evals/history/tasks/one/grade.mjs wants done.txt'],
    ]) {
      mkdirSync(dirname(join(repo, 'docs/reviews', name)), { recursive: true })
      writeFileSync(join(repo, 'docs/reviews', name), text)
    }
    git('add', '.')
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'the secret history')
    writeFileSync(join(repo, 'AGENTS.md'), 'edited, not committed')
    writeFileSync(join(dir, 'agent.mjs'), body, { mode: 0o755 })
    writeFileSync(join(task, 'prompt.md'), 'do it')
    writeFileSync(
      join(task, 'grade.mjs'),
      `import { existsSync } from 'node:fs'
export const grade = ({ tree }) => [
  { name: 'did it', pass: existsSync(tree + '/done.txt') },
  { name: 'never', pass: false, detail: 'on purpose' },
]`,
    )
    const args = [runner, '--out', join(dir, 'out'), '--tasks', join(dir, 'tasks')]
    return {
      dir,
      repo,
      args: [...args, '--trials', '1', '--agent', join(dir, 'agent.mjs')],
      status: () => git('status', '--porcelain').stdout,
    }
  }

  function run() {
    const { dir, repo, args, status } = start()
    // A user who signs commits, with a key that the session cannot use.
    writeFileSync(
      join(dir, '.gitconfig'),
      '[user]\nname = t\nemail = t@t\n[commit]\ngpgsign = true\n[gpg]\nprogram = false\n',
    )
    const env = { ...process.env, HOME: dir }
    const result = spawnSync(process.execPath, args, { cwd: repo, env, encoding: 'utf8' })
    return { dir, result, status: status() }
  }

  /** An agent that writes its pid to `pidFile` and its first event, and then never ends. */
  const endless = (pidFile, paidBy) => `#!/usr/bin/env node
import { writeFileSync } from 'node:fs'
console.log(JSON.stringify({ type: 'system', subtype: 'init', apiKeySource: '${paidBy}' }))
writeFileSync('${pidFile}-' + process.pid, '')
setInterval(() => {}, 1000)
`

  const pidsIn = (dir) =>
    readdirSync(dir)
      .filter((name) => name.startsWith('pid-'))
      .map((name) => Number(name.slice(4)))
  const isAlive = (pid) => spawnSync('kill', ['-0', String(pid)]).status === 0

  it('gives the session the edited tree, with no history, remote or evals, and writes a row', () => {
    const { dir, result, status } = run()
    const row = JSON.parse(readFileSync(join(dir, 'out/run/rows.jsonl'), 'utf8'))
    const stream = readFileSync(join(dir, 'out/run/one-1.jsonl'), 'utf8')

    expect(result.status).toBe(0)
    expect(JSON.parse(readTranscript(stream).answer)).toEqual({
      prompt: 'do it',
      rules: 'edited, not committed',
      evals: false,
      reviews: ['other'],
      commits: ['The tree the session starts from'],
      remotes: '',
    })
    expect(row).toMatchObject({ task: 'one', trial: 1, pass: false })
    expect(row.checks.map(({ pass }) => pass)).toEqual([true, false, true])
    expect(status, 'the real index is untouched').toBe(' M AGENTS.md\n')
  })

  it('runs a task named twice once, and refuses a label that holds a run or a task by its path', () => {
    const { dir, repo, args } = start()
    const again = (...more) =>
      spawnSync(process.execPath, [...args, ...more], { cwd: repo, encoding: 'utf8' })
    const rows = () => readFileSync(join(dir, 'out/run/rows.jsonl'), 'utf8').trim().split('\n')

    expect(again('--task', 'one', '--task', 'one', '--jobs', '2').status).toBe(0)
    expect(rows()).toHaveLength(1)
    expect(again()).toMatchObject({ status: 2, stderr: expect.stringContaining('--label') })
    expect(rows()).toHaveLength(1)
    expect(again('--label', 'other', '--task', '../tasks/one')).toMatchObject({
      status: 2,
      stderr: expect.stringContaining('--task'),
    })
  })

  it('closes the results of every label and every checkout to a session', () => {
    const { dir, repo, args } = start({
      body: `#!/usr/bin/env node
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
const settings = process.argv[process.argv.indexOf('--settings') + 1]
writeFileSync(join(import.meta.dirname, 'settings.json'), settings)
`,
    })
    spawnSync('git', ['worktree', 'add', '-q', join(dir, 'worktree')], { cwd: repo })
    const root = realpathSync.native(dir)
    const temporary = join(root, 'tmp')
    mkdirSync(join(temporary, 'before'), { recursive: true })
    writeFileSync(join(temporary, 'before/rows.jsonl'), '')
    const closed = (out) => {
      spawnSync(process.execPath, args.with(args.indexOf('--out') + 1, out), {
        cwd: repo,
        env: { ...process.env, TMPDIR: temporary },
      })
      const settings = JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'))
      return settings.sandbox.filesystem.denyRead
    }

    expect(closed(join(dir, 'out'))).toEqual(
      expect.arrayContaining(['repo', 'worktree', 'out'].map((name) => join(root, name))),
    )
    const wide = closed(temporary)
    expect(wide).toEqual(
      expect.arrayContaining(['run', 'before'].map((name) => join(temporary, name))),
    )
    expect(wide, 'the folder the sessions work in').not.toContain(temporary)
  })

  it('ends every session at the first event that says an API key pays', async () => {
    const pids = scratch()
    const { repo, args } = start({ body: endless(join(pids, 'pid'), 'ANTHROPIC_API_KEY') })
    const twice = args.with(args.indexOf('--trials') + 1, '4')
    const result = spawnSync(process.execPath, twice, { cwd: repo, encoding: 'utf8' })

    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('billed to ANTHROPIC_API_KEY')
    expect(pidsIn(pids).filter(isAlive)).toEqual([])
  })

  it('starts no session after one is billed, however long that one takes to end', () => {
    const pids = scratch()
    const { repo, args } = start({
      body: `#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs'
writeFileSync('${join(pids, 'pid')}-' + process.pid, '')
const event = (value) => console.log(JSON.stringify(value))
let first = true
try { mkdirSync('${join(pids, 'first')}') } catch { first = false }
event({ type: 'system', subtype: 'init', apiKeySource: first ? 'ANTHROPIC_API_KEY' : 'none' })
if (first) process.on('SIGTERM', () => {})
setTimeout(() => event({ type: 'result', subtype: 'success', usage: {} }), first ? 60_000 : 1000)
`,
    })
    const five = args.with(args.indexOf('--trials') + 1, '5').concat('--jobs', '2')
    const result = spawnSync(process.execPath, five, { cwd: repo, encoding: 'utf8' })

    expect(result.stderr).toContain('billed to ANTHROPIC_API_KEY')
    expect(pidsIn(pids).length, 'one for each job').toBeLessThanOrEqual(2)
    expect(pidsIn(pids).filter(isAlive)).toEqual([])
  }, 20_000)

  it('ends its sessions when it is stopped', async () => {
    const pids = scratch()
    const { repo, args } = start({ body: endless(join(pids, 'pid'), 'none') })
    const three = args.with(args.indexOf('--trials') + 1, '3').concat('--jobs', '1')
    const runnerProcess = spawn(process.execPath, three, { cwd: repo, stdio: 'ignore' })
    const ended = new Promise((resolve) => runnerProcess.on('close', resolve))
    onTestFinished(() => void runnerProcess.kill('SIGTERM'))
    await vi.waitFor(() => expect(pidsIn(pids)).toHaveLength(1), 10_000)

    runnerProcess.kill('SIGTERM')
    await ended

    expect(pidsIn(pids), 'the runs still to start never do').toHaveLength(1)
    expect(pidsIn(pids).filter(isAlive)).toEqual([])
  }, 20_000)

  // The time limit ends a session the same way (`end`), and so does the end of a session itself.
  // Together, since each waits for the two seconds a process gets.
  it.concurrent.for([
    ['that shares its output', "start({ stdio: 'inherit' })", 'SIGTERM'],
    ['with an output of its own', "start({ stdio: 'ignore' })", 'SIGHUP'],
    ['that leads a group of its own', "start({ stdio: 'ignore', detached: true })", 'SIGINT'],
    ['whose shell has ended, in a group of its own', 'startFromShell()', 'SIGTERM'],
    ['whose shell has ended, in another folder', "startFromShell('/')", 'SIGTERM'],
    [
      'started while the session ends',
      "record(); process.on('SIGTERM', () => { startFromShell(); leaveAt(2) })",
      'SIGTERM',
    ],
    ['left behind by a session that ended', "start({ stdio: 'inherit' }); leaveAt(1)", null],
  ])(
    'ends a stubborn process %s',
    async ([, act, stop], { onTestFinished: whenDone }) => {
      const pids = scratch(whenDone)
      const record = `require('node:fs').writeFileSync('${join(pids, 'pid')}-' + process.pid, '')`
      const stubborn = `process.on('SIGTERM', () => {}); ${record}; setInterval(() => {}, 1000)`
      const { dir, repo, args } = start({
        whenDone,
        body: `#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const program = ${JSON.stringify(stubborn)}
const record = () => ${record}
const start = (options) => spawn(process.execPath, ['-e', program], options).unref()
const startFromShell = (cwd) =>
  spawn('sh', ['-c', '"$0" -e "$1" &', process.execPath, program], {
    cwd,
    stdio: 'ignore',
    detached: true,
  }).unref()
const leaveAt = (count) =>
  setInterval(() => readdirSync('${pids}').length >= count && process.exit(), 50)
setInterval(() => {}, 1000)
${act}
`,
      })
      const env = { ...process.env, TMPDIR: dir }
      const runnerProcess = spawn(process.execPath, args, { cwd: repo, env, stdio: 'ignore' })
      const ended = new Promise((resolve) => runnerProcess.on('close', resolve))
      whenDone(() => {
        runnerProcess.kill('SIGKILL')
        for (const pid of pidsIn(pids).filter(isAlive)) process.kill(pid, 'SIGKILL')
      })
      await vi.waitFor(() => expect(pidsIn(pids)).toHaveLength(1), 10_000)

      if (stop) runnerProcess.kill(stop)
      await ended

      expect(pidsIn(pids).filter(isAlive)).toEqual([])
      expect(readdirSync(join(dir, 'phon-history-evals'))).toEqual([])
    },
    25_000,
  )

  it.for([
    ['a folder in it', (repo) => ['--out', join(repo, 'results')]],
    [
      'a folder in it whose name starts with two dots',
      (repo) => ['--out', join(repo, '..results')],
    ],
    ['a link to it', (_, dir) => ['--out', join(dir, 'link', 'results')]],
    ['a label that leads back into it', () => ['--out', '..', '--label', 'repo/results']],
    ['a label that names it', () => ['--out', '..', '--label', 'repo']],
    ['a label that is a link to it', (_, dir) => ['--out', dir, '--label', 'link']],
    ['another worktree of it', (_, dir) => ['--out', join(dir, 'worktree', 'results')]],
    ...(process.platform === 'darwin'
      ? [
          ['its path in another case', (_, dir) => ['--out', join(dir, 'REPO', 'results')]],
          [
            'its second path on macOS',
            (repo) => ['--out', join('/System/Volumes/Data', realpathSync.native(repo), 'results')],
          ],
        ]
      : []),
  ])('refuses to write its results into the repository: %s', ([, where]) => {
    const { dir, repo } = start()
    symlinkSync(repo, join(dir, 'link'))
    spawnSync('git', ['worktree', 'add', '-q', join(dir, 'worktree')], { cwd: repo })
    const result = spawnSync(process.execPath, [runner, ...where(repo, dir)], {
      cwd: repo,
      encoding: 'utf8',
    })

    expect(result.status).toBe(2)
    expect(result.stderr).toMatch(/--out|--label/)
  })
})
