import { strict as assert } from 'node:assert'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const SCRIPT = resolve('scripts/check-private-terms.mjs')

function git(cwd, ...args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`)
  return result.stdout.trim()
}

const dir = mkdtempSync(join(tmpdir(), 'repro-cr-lines-'))
try {
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.name', 'Maintainer')
  git(dir, 'config', 'user.email', 'maintainer@users.noreply.github.com')
  const terms = join(dir, 'terms.txt')
  writeFileSync(terms, 'Example Fellowship\n')

  writeFileSync(
    join(dir, 'cr.md'),
    'one\rtwo\rAt Example\rFellowship.\rfive\rAt Example\rFellowship.\r',
  )
  git(dir, 'add', 'cr.md')
  git(dir, 'commit', '-q', '-m', 'Add CR-only file')

  const res = spawnSync('node', [SCRIPT], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, PRIVATE_TERMS_FILE: terms },
  })
  assert.equal(res.status, 1, `expected exit 1, got ${res.status}`)
  assert.match(res.stderr, /cr\.md:3 holds the term on line 1/, `got:\n${res.stderr}`)
  assert.match(res.stderr, /cr\.md:6 holds the term on line 1/, `got:\n${res.stderr}`)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
