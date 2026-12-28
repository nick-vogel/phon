// A scratch git repository, for the tests of the scripts that read the repository they are run in.
// Each test file removes its own: the vitest config sets `isolate: false`, so an afterEach
// registered here at import would run for the first file only.
import { spawnSync } from 'node:child_process'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { envWithoutGitDiscovery } from './repo-root.mjs'

// Git takes these before the repository's own settings, so a caller's export or `git -c` would name
// the author and the committer.
const IDENTITY = [
  ...['AUTHOR', 'COMMITTER'].flatMap((who) => [`GIT_${who}_NAME`, `GIT_${who}_EMAIL`]),
  'GIT_CONFIG_COUNT',
  'GIT_CONFIG_PARAMETERS',
]

/** What `git <args>` prints in `cwd`, under the repository's own identity. Throws when it fails. */
export function gitIn(cwd, ...args) {
  const env = {
    ...envWithoutGitDiscovery(),
    // The caller's own config can name an author or a committer too.
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
  }
  for (const name of IDENTITY) delete env[name]
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env })
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`)
  return result.stdout.trim()
}

/** What `node <script> <args>` answers when it runs in `cwd`. */
export function runIn(cwd, script, args, { env, ...options } = {}) {
  return spawnSync('node', [script, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...envWithoutGitDiscovery(), ...env },
    ...options,
  })
}

/** An empty repository on `main`, in a new temporary folder whose path it answers. */
export async function initScratchRepo(prefix) {
  const repo = await mkdtemp(join(tmpdir(), prefix))
  gitIn(repo, 'init', '-q', '-b', 'main')
  gitIn(repo, 'config', 'user.name', 'Maintainer')
  gitIn(repo, 'config', 'user.email', 'maintainer@users.noreply.github.com')
  return repo
}
