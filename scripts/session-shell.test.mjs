import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { runFromRepoRoot } from './lib/repo-root.mjs'
import { useTempDirs } from './lib/temp-dirs.mjs'

const hook = join(runFromRepoRoot(), '.claude/hooks/session-shell.sh')
const tempDir = useTempDirs()

/** The session's environment file after so many starts, where another hook left `before` in it. */
function envFileAfter(starts, before = '') {
  const file = join(tempDir('session-shell-'), 'env.sh')
  writeFileSync(file, before)
  for (let start = 0; start < starts; start += 1) {
    // What a SessionStart hook prints goes into the prompt.
    expect(execFileSync(hook, { env: { ...process.env, CLAUDE_ENV_FILE: file } }).length).toBe(0)
  }
  return file
}

describe('the session shell hook', () => {
  it('writes its part once, however often a session starts, after what another hook left', () => {
    const text = readFileSync(envFileAfter(3, 'export A=1'), 'utf8')

    expect(text.startsWith('export A=1\n')).toBe(true)
    expect(text.split('NO_NOMATCH')).toHaveLength(2)
  })

  it('writes nothing and passes where Claude Code gives it no file', () => {
    const { CLAUDE_ENV_FILE: _, ...env } = process.env

    expect(spawnSync(hook, { env, encoding: 'utf8' })).toMatchObject({
      status: 0,
      stdout: '',
      stderr: '',
    })
  })

  // CI's Linux image has no zsh. There the Bash tool runs bash, which passes such a glob on without
  // the line, so its run proves that the line leaves bash alone: with unset variables refused, with an
  // exit at the first failure, and started from a zsh that exports its version.
  it.for(['/bin/zsh', '/bin/bash'].filter(existsSync))(
    'has %s run a command whose glob matches no file, and the rest of its line',
    (shell) => {
      const dir = tempDir('session-shell-')
      writeFileSync(join(dir, 'a.ts'), 'needle\n')
      const command = 'grep -rl needle --include=*.nope --include=*.ts . ; echo after'
      const result = spawnSync(shell, ['-euc', `. "${envFileAfter(1)}"; ${command}`], {
        cwd: dir,
        env: { ...process.env, ZSH_VERSION: '5.9' },
        encoding: 'utf8',
      })

      expect(result).toMatchObject({ status: 0, stdout: './a.ts\nafter\n', stderr: '' })
    },
  )
})
