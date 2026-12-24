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

function check(cwd, args, termsPath) {
  return spawnSync('node', [SCRIPT, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, PRIVATE_TERMS_FILE: termsPath },
  })
}

const dir = mkdtempSync(join(tmpdir(), 'repro-merge-preexisting-'))
try {
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.name', 'Maintainer')
  git(dir, 'config', 'user.email', 'maintainer@users.noreply.github.com')
  const terms = join(dir, 'terms.txt')
  writeFileSync(terms, 'Example Fellowship\n')

  writeFileSync(join(dir, 'notes.md'), 'At Example\nspacer\nFellowship.\nconflict\n')
  git(dir, 'add', 'notes.md')
  git(dir, 'commit', '-q', '-m', 'Base')

  git(dir, 'checkout', '-q', '-b', 'feature')
  writeFileSync(join(dir, 'notes.md'), 'At Example\nspacer\nFellowship.\nfeature-line\n')
  git(dir, 'add', 'notes.md')
  git(dir, 'commit', '-q', '-m', 'Feature edits line 4 only')

  git(dir, 'checkout', '-q', 'main')
  writeFileSync(join(dir, 'notes.md'), 'At Example\nFellowship.\nmain-line\n')
  git(dir, 'add', 'notes.md')
  git(dir, 'commit', '-q', '-m', 'Main already held wrapped term before range')
  const mainHead = git(dir, 'rev-parse', 'HEAD')

  git(dir, 'checkout', '-q', 'feature')
  spawnSync('git', ['merge', '-q', 'main'], { cwd: dir })
  writeFileSync(join(dir, 'notes.md'), 'At Example\nFellowship.\nresolved\n')
  git(dir, 'add', 'notes.md')
  git(dir, 'commit', '-q', '-m', 'Merge main keeping its intact lines')

  const res = check(dir, ['--range', `${mainHead}..HEAD`], terms)
  assert.equal(
    res.status,
    0,
    `--range falsely blamed merge commit for term already intact on main (exit ${res.status}):\n${res.stderr}`,
  )
} finally {
  rmSync(dir, { recursive: true, force: true })
}
