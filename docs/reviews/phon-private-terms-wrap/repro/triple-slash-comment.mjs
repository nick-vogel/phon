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

const dir = mkdtempSync(join(tmpdir(), 'repro-triple-slash-'))
try {
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.name', 'Maintainer')
  git(dir, 'config', 'user.email', 'maintainer@users.noreply.github.com')
  const terms = join(dir, 'terms.txt')
  writeFileSync(terms, 'Example Fellowship\n')

  writeFileSync(join(dir, 'README.md'), 'init\n')
  git(dir, 'add', 'README.md')
  git(dir, 'commit', '-q', '-m', 'Base')
  const base = git(dir, 'rev-parse', 'HEAD')

  const sample = '/// At Example\n/// Fellowship.\n'
  writeFileSync(join(dir, 'doc.ts'), sample)
  git(dir, 'add', 'doc.ts')
  git(dir, 'commit', '-q', '-m', 'Add triple-slash wrapped term')

  const treeRes = check(dir, [], terms)
  const rangeRes = check(dir, ['--range', `${base}..HEAD`], terms)
  const stdinRes = check(dir, ['--stdin'], terms, sample)

  assert.equal(treeRes.status, 1, `tree mode missed /// wrapped term (exit ${treeRes.status})`)
  assert.equal(rangeRes.status, 1, `--range missed /// wrapped term (exit ${rangeRes.status})`)
  assert.equal(stdinRes.status, 1, `--stdin missed /// wrapped term (exit ${stdinRes.status})`)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
