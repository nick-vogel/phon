import { spawnSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

// check-release-tag.mjs against a scratch git repository, whose `main` stands in for origin/main.
const SCRIPT = fileURLToPath(new URL('./check-release-tag.mjs', import.meta.url))

let dir
afterEach(async () => {
  if (dir) {
    await rm(dir, { recursive: true, force: true })
    dir = undefined
  }
})

function gitIn(cwd, ...args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`)
  return result.stdout.trim()
}

function git(...args) {
  return gitIn(dir, ...args)
}

async function commitIn(cwd, file, message) {
  await writeFile(join(cwd, file), `${message}\n`)
  gitIn(cwd, 'add', file)
  gitIn(cwd, 'commit', '-q', '-m', message)
  return gitIn(cwd, 'rev-parse', 'HEAD')
}

function commit(file, message) {
  return commitIn(dir, file, message)
}

async function initRepo() {
  const repo = await mkdtemp(join(tmpdir(), 'release-tag-'))
  gitIn(repo, 'init', '-q', '-b', 'main')
  gitIn(repo, 'config', 'user.name', 'Maintainer')
  gitIn(repo, 'config', 'user.email', 'maintainer@users.noreply.github.com')
  const sha = await commitIn(repo, 'README.md', 'First commit')
  return { repo, sha }
}

/** A scratch repository with one commit on `main`, whose SHA it answers. */
async function scratch() {
  const created = await initRepo()
  dir = created.repo
  return created.sha
}

function check(args, cwd = dir) {
  return spawnSync('node', [SCRIPT, ...args], { cwd, encoding: 'utf8' })
}

describe('the release tag check', () => {
  let sharedDir
  let sharedSha
  beforeAll(async () => {
    const created = await initRepo()
    sharedDir = created.repo
    sharedSha = created.sha
  })
  afterAll(async () => {
    if (sharedDir) await rm(sharedDir, { recursive: true, force: true })
  })

  it('accepts a server tag on a commit on main', () => {
    const result = check(
      ['--tag', 'server-2026-12-06.1', '--commit', sharedSha, '--main', 'main'],
      sharedDir,
    )

    expect(result.stderr).toBe('')
    expect(result.status).toBe(0)
  })

  it('accepts the tenth release of a day', () => {
    expect(
      check(['--tag', 'server-2026-12-06.10', '--commit', sharedSha, '--main', 'main'], sharedDir)
        .status,
    ).toBe(0)
  })

  it.each([
    ['no prefix', '2026-12-06.1'],
    ['another prefix', 'app-2026-12-06.1'],
    ['no release number', 'server-2026-12-06'],
    ['release number 0', 'server-2026-12-06.0'],
    ['a release number with a leading zero', 'server-2026-12-06.01'],
    ['a short year', 'server-26-12-06.1'],
    ['an unpadded month', 'server-2026-1-06.1'],
    ['a month past 12', 'server-2026-13-06.1'],
    ['a day the month does not have', 'server-2026-02-30.1'],
    ['a suffix', 'server-2026-12-06.1-hotfix'],
    ['a leading v', 'vserver-2026-12-06.1'],
  ])('refuses a tag with %s, naming the format', (_case, tag) => {
    const result = check(['--tag', tag, '--commit', sharedSha, '--main', 'main'], sharedDir)

    expect(result.status).toBe(1)
    expect(result.stderr).toContain(tag)
    expect(result.stderr).toContain('server-YYYY-MM-DD.N')
  })

  it('refuses a commit that is not on main, naming it', async () => {
    await scratch()
    git('switch', '-q', '-c', 'side')
    const side = await commit('side.md', 'A commit only on a side branch')

    const result = check(['--tag', 'server-2026-12-06.1', '--commit', side, '--main', 'main'])

    expect(result.status).toBe(1)
    expect(result.stderr).toContain(side)
    expect(result.stderr).toContain('is not on main')
  })

  it('refuses a commit git does not know', () => {
    const unknown = 'f'.repeat(40)

    const result = check(
      ['--tag', 'server-2026-12-06.1', '--commit', unknown, '--main', 'main'],
      sharedDir,
    )

    expect(result.status).toBe(1)
    expect(result.stderr).toContain(unknown)
  })

  it('refuses when git does not know the main branch, so a checkout with no main never deploys', () => {
    const result = check(
      ['--tag', 'server-2026-12-06.1', '--commit', sharedSha, '--main', 'origin/main'],
      sharedDir,
    )

    expect(result.status).toBe(2)
    expect(result.stderr).toContain('origin/main')
  })

  describe('with --newest, for a rollback run on a release tag', () => {
    /** Tags each name on the scratch repository's only commit, and answers that commit. */
    async function tagged(...tags) {
      const sha = await scratch()
      for (const name of tags) git('tag', name)
      return sha
    }

    it('accepts the newest server tag, ignoring tags in other formats', async () => {
      const sha = await tagged('server-2026-12-06.1', 'server-2026-12-06.2', 'v9', 'server-next')

      const result = check([
        '--tag',
        'server-2026-12-06.2',
        '--commit',
        sha,
        '--main',
        'main',
        '--newest',
      ])

      expect(result.stderr).toBe('')
      expect(result.status).toBe(0)
    })

    it.each([
      ['a later release the same day', ['server-2026-12-06.2'], 'server-2026-12-06.2'],
      [
        'a tenth release, by number and not by text',
        ['server-2026-12-06.9', 'server-2026-12-06.10'],
        'server-2026-12-06.10',
      ],
      [
        'a release on a later day',
        ['server-2026-12-06.9', 'server-2026-12-07.1'],
        'server-2026-12-07.1',
      ],
    ])('refuses an older tag when there is %s, naming the newest', async (_case, later, newest) => {
      const sha = await tagged('server-2026-12-06.1', ...later)

      const tag = 'server-2026-12-06.1'
      const result = check(['--tag', tag, '--commit', sha, '--main', 'main', '--newest'])

      expect(result.status).toBe(1)
      expect(result.stderr).toContain(`${newest} is newer`)
    })
  })

  it('refuses to run without a tag, a commit and a main branch', () => {
    const result = check(['--tag', 'server-2026-12-06.1', '--commit', sharedSha], sharedDir)

    expect(result.status).toBe(2)
    expect(result.stderr).toContain('--main')
  })
})
