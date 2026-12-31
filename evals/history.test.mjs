import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, onTestFinished } from 'vitest'
import { repeatedTestRuns, testRuns } from './history/lib/checks.mjs'
import { commitAll, sessionArgs, sessionEnv, sessionSettings } from './history/lib/run.mjs'
import { slipsOf } from './history/lib/slips.mjs'
import { readTranscript } from './history/lib/transcript.mjs'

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
