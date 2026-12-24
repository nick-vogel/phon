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

function check(cwd, args, termsPath, input) {
  return spawnSync('node', [SCRIPT, ...args], {
    cwd,
    encoding: 'utf8',
    input,
    env: { ...process.env, PRIVATE_TERMS_FILE: termsPath },
  })
}

const dir = mkdtempSync(join(tmpdir(), 'repro-hyphen-'))
try {
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.name', 'Maintainer')
  git(dir, 'config', 'user.email', 'maintainer@users.noreply.github.com')
  const terms = join(dir, 'terms.txt')
  writeFileSync(terms, 'retired-\nword:acme-\nExample - Fellowship\nAlpha- Beta\n')

  writeFileSync(join(dir, 'old.md'), 'retired-\nold\n\nacme-\nold2\n')
  git(dir, 'add', 'old.md')
  git(dir, 'commit', '-q', '-m', 'Base with pre-existing trailing-hyphen terms')
  const base = git(dir, 'rev-parse', 'HEAD')

  writeFileSync(join(dir, 'old.md'), 'retired-\n  unrelated\n\nacme-\n  unrelated2\n')
  git(dir, 'add', 'old.md')
  git(dir, 'commit', '-q', '-m', 'Edit only lines beneath pre-existing terms')

  const rangeRes = check(dir, ['--range', `${base}..HEAD`], terms)
  const blankRes = check(dir, ['--stdin'], terms, 'Example -\n\nFellowship\n\nAlpha-\n\nBeta\n')

  const failures = []
  if (rangeRes.status !== 0) {
    failures.push(`--range falsely blamed commit (exit ${rangeRes.status}):\n${rangeRes.stderr}`)
  }
  if (blankRes.status !== 0) {
    failures.push(
      `--stdin matched across a blank line (exit ${blankRes.status}):\n${blankRes.stderr}`,
    )
  }
  assert.equal(failures.length, 0, failures.join('\n'))
} finally {
  rmSync(dir, { recursive: true, force: true })
}
