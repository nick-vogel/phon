import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(fileURLToPath(new URL('../../../../..', import.meta.url)))
const hook = process.env.HOOK_PATH ?? join(repoRoot, '.claude/hooks/session-shell.sh')
const shells = ['/bin/sh', '/bin/dash'].filter(existsSync)

const dir = mkdtempSync(join(tmpdir(), 'session-shell-repro-'))
try {
  const readOnlyFile = join(dir, 'readonly.sh')
  writeFileSync(readOnlyFile, '')
  chmodSync(readOnlyFile, 0o444)

  const missingParent = join(dir, 'missing-dir', 'env.sh')

  const directoryPath = join(dir, 'env-dir')
  mkdirSync(directoryPath)

  const cases = [
    ['read-only file', readOnlyFile],
    ['missing parent directory', missingParent],
    ['directory path', directoryPath],
  ]

  const failures = []
  for (const shell of shells) {
    for (const [label, target] of cases) {
      const result = spawnSync(shell, [hook], {
        env: { ...process.env, CLAUDE_ENV_FILE: target },
        encoding: 'utf8',
      })
      if (result.status !== 0 || result.stdout !== '' || result.stderr !== '') {
        failures.push(
          `${shell} (${label}): status=${result.status} stdout=${JSON.stringify(result.stdout)} stderr=${JSON.stringify(result.stderr)}`,
        )
      }
    }
  }

  if (failures.length > 0) {
    console.error(`FAIL (${failures.length} of ${shells.length * cases.length} cases):`)
    for (const line of failures) console.error(`  ${line}`)
    process.exit(1)
  }

  console.log(`PASS (${shells.length * cases.length} cases across ${shells.join(', ')})`)
} finally {
  chmodSync(join(dir, 'readonly.sh'), 0o644)
  rmSync(dir, { recursive: true, force: true })
}
