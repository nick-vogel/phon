import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { REPO_ROOT } from './repo-root.mjs'

// THE ENFORCEMENT HALF OF `repo-root.mjs`.
//
// That module only helps the scripts that actually CALL it, so the rule is
// mechanical here rather than remembered: a script that spawns a child process
// must run in its own checkout first, because a child inherits the parent's
// working directory and will otherwise resolve its own relative paths against
// whatever directory the operator was standing in.

const SCRIPTS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * Scripts that read the checkout they are CALLED from, on purpose, so they must not move to
 * their own. `check-private-terms.mjs` checks the repository its caller is in,
 * `check-release-tag.mjs` asks the caller's git about the release's commit, and
 * `check-rollback-target.mjs` reads the caller's wrangler.jsonc, and asks the caller's git for it
 * at the version's commit. The tests of each run them inside scratch repositories, so moving them
 * to their own checkout would check the wrong repository and pass. Their tests spawn them the same
 * way.
 */
const READS_THE_CALLERS_CHECKOUT = [
  'check-private-terms.mjs',
  'check-private-terms.test.mjs',
  'check-release-tag.mjs',
  'check-release-tag.test.mjs',
  'check-rollback-target.mjs',
  'check-rollback-target.test.mjs',
]

/**
 * Tests that spawn a script by its absolute path, when that script reads no path and spawns
 * nothing, so no working directory can aim it at another checkout: `smoke-check.mjs` only sends
 * HTTP requests to the origin it is given.
 */
const SPAWNS_ONLY_PATHLESS_SCRIPTS = ['smoke-check.test.mjs']

/** Every `.mjs` in `scripts/`, excluding the `lib/` helpers themselves and the scripts above. */
const scriptFiles = readdirSync(SCRIPTS_DIR)
  .filter((f) => f.endsWith('.mjs'))
  .filter((f) => !READS_THE_CALLERS_CHECKOUT.includes(f))
  .filter((f) => !SPAWNS_ONLY_PATHLESS_SCRIPTS.includes(f))
  .map((f) => ({ name: f, source: readFileSync(join(SCRIPTS_DIR, f), 'utf8') }))

/** Comment lines stripped, so a mention in prose is never mistaken for a call. */
const codeOf = (source) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n')

/** The child_process entry points that launch something. */
const SPAWN_NAMES = ['execSync', 'execFileSync', 'spawnSync', 'execFile', 'spawn', 'exec', 'fork']

/**
 * Does this source spawn a child process, and where does it first do so?
 * Returns `-1` when it does not.
 *
 * It asks only whether the file names `child_process` at all, since an import has many spellings,
 * and where it calls a launcher as a bare identifier. The lookbehind is for `re.exec(...)`, which
 * spawns nothing.
 */
const firstSpawnIndex = (code) => {
  if (!code.includes('child_process')) return -1
  const call = new RegExp(String.raw`(?<![.\w$])(${SPAWN_NAMES.join('|')})\s*\(`)
  return code.search(call)
}

describe('repo-root', () => {
  it('resolves the checkout containing scripts/', () => {
    expect(SCRIPTS_DIR).toBe(join(REPO_ROOT, 'scripts'))
  })

  it('names a checkout that has this project in it', () => {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8'))
    expect(pkg.name).toBe('phon')
  })
})

describe('every script that spawns a child runs in its own checkout first', () => {
  // Anti-vacuity. If the detector ever stops matching, this whole block passes by
  // finding nothing to check, which is the failure mode it exists to prevent.
  // In this repo the one direct spawner is `pnpm env:check`. The env wrapper
  // spawns through `lib/run-child.mjs`, and runs from its root all the same.
  it('finds the spawning scripts at all', () => {
    const spawners = scriptFiles
      .filter((f) => firstSpawnIndex(codeOf(f.source)) !== -1)
      .map((f) => f.name)
    expect(spawners).toContain('check-local-env.mjs')
  })

  // The call has to come BEFORE the spawn, or the child is already launched from
  // the wrong directory by the time it happens.
  it('calls it before the first spawn, not after', () => {
    const outOfOrder = scriptFiles
      .filter((f) => firstSpawnIndex(codeOf(f.source)) !== -1)
      .filter((f) => {
        const code = codeOf(f.source)
        const call = code.search(/runFromRepoRoot\s*\(/)
        return call === -1 || call > firstSpawnIndex(code)
      })
      .map((f) => f.name)

    expect(
      outOfOrder,
      `runFromRepoRoot must run before the first spawn in: ${outOfOrder.join(', ')}`,
    ).toEqual([])
  })
})
