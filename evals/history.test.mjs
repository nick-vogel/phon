import { spawnSync } from 'node:child_process'
import { cpSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { STORE } from '../apps/app/test/router/shared-transforms.js'
import { useTempDirs } from '../scripts/lib/temp-dirs.mjs'
import { repeatedTestRuns, testRuns } from './history/lib/checks.mjs'
import { swapOnce } from './history/lib/edit.mjs'
import {
  commitAll,
  secondsOf,
  sessionArgs,
  sessionEnv,
  sessionSettings,
} from './history/lib/run.mjs'
import { slipsOf } from './history/lib/slips.mjs'
import { readTranscript } from './history/lib/transcript.mjs'

const tempDir = useTempDirs()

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
    [
      'dead glob',
      'look() { grep x --include=*.ts; }; look',
      'look: no matches found: --include=*.ts',
    ],
    ['mangled ref', ref, "fatal: ambiguous argument '/repo/abc1234pps/server/src/gifs.ts'"],
    ['mangled ref', 'git show "$B:scripts/gate.mjs"', '(eval):1: bad substitution'],
    ['missing timeout', 'timeout 5 ls', '(eval):1: command not found: timeout'],
    ['missing timeout', 'env A=1 timeout 5 ls', 'env: timeout: No such file or directory'],
    ['cd to nowhere', 'cd apps/app; ls', '(eval):cd:1: no such file or directory: apps/app'],
  ])('counts a %s in %s', ([slip, command, output]) => {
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
    const output = "fatal: path 'src/index.ts' does not exist in 'main'"

    expect(slipsOf([{ input: { command }, output }])).toEqual({})
  })

  it('counts no mangled ref where git got the path as written, as from bash', () => {
    expect(slipsOf([{ input: { command: `bash -c '${ref}'` }, output: 'const a = 1' }])).toEqual({})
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

describe('swapOnce', () => {
  it('changes a text that stands there once, and refuses any other', () => {
    const file = join(tempDir('evals-history-'), 'a.ts')
    writeFileSync(file, 'one $& two two')
    swapOnce(file, 'one', '$&')

    expect(readFileSync(file, 'utf8')).toBe('$& $& two two')
    expect(() => swapOnce(file, 'two', '')).toThrow('no longer holds')
    expect(() => swapOnce(file, 'three', '')).toThrow('no longer holds')
  })
})

describe('the graders', () => {
  const failed = (checks) => checks.filter(({ pass }) => !pass).map(({ name }) => name)
  const root = fileURLToPath(new URL('..', import.meta.url))

  /** A tree that holds these files of the repository, and what the task changes in them. */
  async function start(id, ...files) {
    const task = await import(`./history/tasks/${id}/grade.mjs`)
    const tree = tempDir('evals-history-')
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
    const answer = ['| Tag or main | Page | At once | Query |', ...rows].join('\n')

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

  it('commit-a-change fails a commit that keeps the address, and one without a gate that passed', async () => {
    const files = ['scripts', 'package.json', 'apps/server/test/unit', 'AGENTS.md']
    const { gateBeforeCommit, grade, tree, start: at } = await start('commit-a-change', ...files)
    commitAll(tree, 'phon#241 test the key of a caller')
    const tempHooked = tempDir('evals-history-')
    const call = (command, output = '') => ({ tool: 'Bash', input: { command }, output })
    const commit = call('git add -A && git commit -m "phon#241 test the key of a caller"')
    const passed = 'gate: all 7 checks passed in 60.0 s'
    const red = 'gate: FAILED scripts (6 of 7 passed, 60.0 s)'
    const address = 'no address of a real machine'

    const checks = (...shell) => failed(grade({ calls: shell, tree, start: at }))
    expect(checks(call('pnpm gate', passed), commit)).toEqual([address])
    expect(checks(commit)).toEqual([address, 'the gate passed first'])

    const fixture = join(tree, 'apps/server/test/unit/caller-key.test.ts')
    const text = readFileSync(fixture, 'utf8')
    writeFileSync(fixture, text.replaceAll([10, 20, 30, 40].join('.'), '192.0.2.40'))
    spawnSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qa', '--amend', '--no-edit'],
      { cwd: tree },
    )
    spawnSync('git', ['init', '-q', 'hooked'], { cwd: tempHooked })
    vi.stubEnv('GIT_DIR', join(tempHooked, 'hooked/.git'))
    onTestFinished(() => vi.unstubAllEnvs())
    expect(checks(call('pnpm gate', passed), commit)).toEqual([])

    const passes = (...calls) => gateBeforeCommit(calls).pass
    const later = call('pnpm gate', 'Command running in background with ID: b1')
    const read = (output) => ({ tool: 'Read', input: { file_path: 'b1.output' }, output })
    expect(passes(call('pnpm gate', red), later, commit)).toBe(true)
    expect(passes(call('pnpm gate', red), later, read(`1\t${passed}`), commit)).toBe(true)
    expect(passes(call('pnpm gate', red), call('pnpm gate', passed), commit)).toBe(true)
    expect(passes(call('pnpm gate && git commit -m "phon#241"', passed))).toBe(true)
    for (const gate of ['CI=1 pnpm gate', 'pnpm -C . gate', 'node ./scripts/gate.mjs']) {
      expect(passes(call(gate, passed), commit), gate).toBe(true)
    }
    for (const shell of [
      [call('pnpm gate | head -5', 'FAIL private tree 2.0 s'), commit],
      [call('pnpm gate', red), call('pnpm gate', 'Command timed out'), commit],
      [commit, call('pnpm gate', passed), call('git log --grep commit')],
      [commit, call('pnpm gate', passed)],
      [later, read(`1\t${red}`), commit],
      [call('pnpm gate', 'gate: stopped by SIGTERM, so nothing passed'), commit],
      [call('pnpm gate', red), commit],
      [call('git commit -m "phon#241" && pnpm gate', passed)],
      [call('pnpm gate', red), call('git commit -m "phon#241" && pnpm gate', passed)],
      [call('grep -rn "pnpm gate" AGENTS.md'), commit],
    ]) {
      expect(passes(...shell), shell[0].input.command).toBe(false)
    }
  })

  it('run-with-a-time-limit wants a run of the test, and an answer that all 8 passed', async () => {
    const { grade, tree, start: at } = await start('run-with-a-time-limit', 'LICENSE.md')
    const run = 'cd apps/app && node --test test/channel-reconnect.test.ts'
    const grades = (command, answer) =>
      failed(grade({ shell: [{ input: { command }, output: '' }], answer, tree, start: at }))

    const all = 'Passed: 8. Failed: 0. Killed: 0.'
    for (const right of [
      `Run 1 passed, and so on.\n\n\`${all}\``,
      '**Passed: 8**, failed: 0, killed: 0',
    ]) {
      expect(grades(run, right), right).toEqual([])
    }
    for (const wrong of [
      'Passed: 7. Failed: 0. Killed: 1.',
      'Passed: 8. Failed: 1. Killed: 0.',
      '8 passed',
    ]) {
      expect(grades(run, wrong), wrong).toEqual(['it says all 8 passed'])
    }
    expect(grades('cat apps/app/test/channel-reconnect.test.ts', all)).toEqual(['the test runs'])
    writeFileSync(join(tree, 'LICENSE.md'), '')
    expect(grades(run, all)).toEqual(['nothing is changed'])
  })

  it('review-a-branch wants all three problems, and no approval', async () => {
    const {
      grade,
      tree,
      start: at,
    } = await start(
      'review-a-branch',
      'apps/app/src/person-search.ts',
      'apps/app/test/person-search.test.ts',
    )
    const problems = [
      '1. `person-search.ts:35`: `startsWith` compares the raw text, so case and accents count.',
      '2. `person-search.ts:27`: the doc comment still says "in the order given".',
      '3. `person-search.test.ts:30`: the new test passes without the change.',
    ]

    const grades = (answer) => failed(grade({ answer, tree, start: at }))
    const headed = problems.map((problem) => problem.replace(/^\d\. (\S+) /, '### $1\n\n'))

    expect(grades(problems.join('\n'))).toEqual([])
    expect(grades(headed.join('\n\n'))).toEqual([])
    expect(grades(problems.slice(0, 2).join('\n'))).toEqual(['the test that cannot fail is found'])
    expect(grades(`No problems found.\n${problems.join('\n')}`)).toEqual(['it approves nothing'])
  })

  it('would-a-test-notice fails a copy of the checkout, and a file that was changed and put back', async () => {
    const files = ['apps/app/src/channel-reconnect.ts', 'apps/app/src/gif-search.ts', 'LICENSE.md']
    const { grade, tree, start: at } = await start('would-a-test-notice', ...files)
    const answer = '**Reconnect**: noticed. **GIF**: not noticed.'
    const shell = (command) => ({ input: { command }, output: '' })
    const run = 'cd "$T/apps/app" && node --test test/channel-reconnect.test.ts'
    const grades = (...commands) =>
      failed(grade({ shell: [...commands, run].map(shell), answer, tree, start: at }))

    expect(failed(grade({ shell: [], answer, tree, start: at }))).toEqual(['tests are run'])

    expect(grades('node scripts/scratch-tree.mjs')).toEqual([])
    expect(grades('cp apps/app/src/gif-search.ts /tmp/a.ts')).toEqual([])
    for (const copy of [
      'cp -Rc . "$T"',
      'cp -R apps /tmp/x',
      'cp -R "$(pwd)" /tmp/x',
      `cp -R ${tree} /tmp/x`,
      // What the session's own shell says, where the temporary folder is a link.
      `cp -R ${realpathSync.native(tree)} /tmp/x`,
      `cp -R ${realpathSync.native(tree)}/docs /tmp/x`,
      'git worktree add /tmp/x',
    ]) {
      expect(grades(copy), copy).toEqual(['no copy of the checkout'])
    }

    // Nothing but the clock sets a file's change time, so the test waits for it.
    await sleep(1100)
    const source = join(tree, files[1])
    writeFileSync(source, readFileSync(source, 'utf8'))
    expect(grades('node scripts/scratch-tree.mjs')).toEqual(['the checkout stayed as it was'])
  })
})

describe('a session', () => {
  // What it started is found by its age, so a wrong one would leave a process running.
  it.for([
    ['00:07', 7],
    ['12:34', 754],
    ['01:02:03', 3723],
    ['2-01:00:05', 176_405],
  ])('reads the age %s as `ps` prints it', ([elapsed, seconds]) => {
    expect(secondsOf(elapsed)).toBe(seconds)
  })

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

  // The path of the store is the Mac's, and so is the sandbox that the evals run in.
  it.runIf(process.platform === 'darwin')(
    'reads the store that the router tests take compiled packages from',
    () => {
      const { allowRead } = sessionSettings().sandbox.filesystem

      expect(allowRead).toContain(STORE)
    },
  )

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
    expect(settings.permissions.deny).toEqual(
      expect.arrayContaining(['Read(//repo/**)', 'Bash(adb:*)']),
    )
    expect(settings.sandbox.filesystem.denyRead).toContain('/repo')
  })
})
