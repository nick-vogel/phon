import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

// check-rollback-target.mjs against a scratch git repository, whose `apps/server/wrangler.jsonc`
// gains Durable Object migrations commit by commit, and a version file standing in for what
// `wrangler versions view <id> --json` prints.
const SCRIPT = fileURLToPath(new URL('./check-rollback-target.mjs', import.meta.url))
const CONFIG = 'apps/server/wrangler.jsonc'
const VERSION_ID = '3f2a1b0c-9d8e-4f7a-8b6c-5d4e3f2a1b0c'
const V1 = [{ tag: 'v1', new_sqlite_classes: ['ChurchDirectory', 'Channel'] }]
const V2 = [...V1, { tag: 'v2', new_sqlite_classes: ['ChurchRegistry'] }]

let dir
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true })
  dir = undefined
})

function git(...args) {
  const result = spawnSync('git', args, { cwd: dir, encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`)
  return result.stdout.trim()
}

/** The Worker's configuration with these migrations, commented as wrangler.jsonc is. */
function config(migrations, extra = {}) {
  return [
    '{',
    '  // The Worker (https://developers.cloudflare.com/workers/), as wrangler reads it.',
    '  "name": "phon-server",',
    ...Object.entries(extra).map(
      ([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)},`,
    ),
    '  /* One entry per Durable Object class migration, oldest first. */',
    `  "migrations": ${JSON.stringify(migrations)},`,
    '}',
  ].join('\n')
}

/** Commits this configuration and answers the commit's SHA. */
async function commitConfig(text, message) {
  await writeFile(join(dir, CONFIG), `${text}\n`)
  git('add', CONFIG)
  git('commit', '-q', '-m', message)
  return git('rev-parse', 'HEAD')
}

/** An empty scratch repository with a folder for the Worker's configuration. */
async function scratch() {
  dir = await mkdtemp(join(tmpdir(), 'rollback-target-'))
  await mkdir(join(dir, 'apps/server'), { recursive: true })
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Maintainer')
  git('config', 'user.email', 'maintainer@users.noreply.github.com')
}

/**
 * A scratch repository whose history adds migration v1, then a commit with no migration, then
 * v2. Answers the SHAs of the last two. The working tree holds v2.
 */
async function history() {
  await scratch()
  await commitConfig(config(V1), 'Migration v1')
  return {
    beforeV2: await commitConfig(config(V1, { compatibility_date: '2026-11-12' }), 'No migration'),
    v2: await commitConfig(config(V2), 'Migration v2'),
  }
}

/** Writes the version file wrangler would print for a version with these annotations. */
async function versionFile(annotations, id = VERSION_ID) {
  const path = join(dir, 'version.json')
  const version = { id, number: 7, metadata: { created_on: '2026-12-06T12:00:00Z' }, annotations }
  await writeFile(path, JSON.stringify(version, null, 2))
  return path
}

/** A version that a release deployed from this commit: its tag is the commit SHA. */
function released(sha) {
  return versionFile({ 'workers/tag': sha, 'workers/message': 'server-2026-12-06.1' })
}

function check(file, { id = VERSION_ID, config: path = CONFIG } = {}) {
  return run(['--version-id', id, '--version-file', file, '--config', path])
}

function run(args) {
  return spawnSync('node', [SCRIPT, ...args], { cwd: dir, encoding: 'utf8' })
}

describe('the rollback target check', () => {
  it('refuses a version deployed before the newest migration, naming the migration and the commit', async () => {
    const { beforeV2 } = await history()

    const result = check(await released(beforeV2))

    expect(result.status).toBe(1)
    expect(result.stderr).toContain('v2')
    expect(result.stderr).toContain(beforeV2)
    expect(result.stdout).toBe('')
  })

  it('refuses a version that has no migration at all when the Worker has one', async () => {
    await history()
    const empty = await commitConfig(config([]), 'No migrations')
    await commitConfig(config(V2), 'Back to v2')

    const result = check(await released(empty))

    expect(result.status).toBe(1)
    expect(result.stderr).toContain(`${empty}, which predates Durable Object migration v2`)
    expect(result.stderr).toContain('its newest migration is none')
  })

  it('refuses a version from before Durable Objects, whose config has no migrations', async () => {
    await history()
    const before = await commitConfig('{ "name": "phon-server" }', 'No Durable Objects yet')
    await commitConfig(config(V2), 'Back to v2')

    const result = check(await released(before))

    expect(result.status).toBe(1)
    expect(result.stderr).toContain(`${before}, which predates Durable Object migration v2`)
  })

  it('allows the version the newest migration arrived with, and prints its commit', async () => {
    const { v2 } = await history()

    const result = check(await released(v2))

    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe(v2)
  })

  it('allows a version after the newest migration', async () => {
    const { v2 } = await history()
    const after = await commitConfig(
      config(V2, { compatibility_date: '2026-12-01' }),
      'No migration after v2',
    )
    git('checkout', '-q', v2)

    const result = check(await released(after))

    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe(after)
  })

  it('allows any version when the Worker has no migration', async () => {
    await scratch()
    const sha = await commitConfig('{ "name": "phon-server" }', 'No Durable Objects')

    const result = check(await released(sha))

    expect(result.status).toBe(0)
    expect(result.stdout.trim()).toBe(sha)
  })

  it.each([
    ['no annotations', undefined],
    ['no tag', { 'workers/message': 'Rollback' }],
    ['a tag that is not a commit SHA', { 'workers/tag': 'server-2026-12-06.1' }],
    ['a short SHA', { 'workers/tag': 'abc1234' }],
  ])(
    'refuses a version with %s, since nothing names its migrations',
    async (_case, annotations) => {
      await history()

      const result = check(await versionFile(annotations))

      expect(result.status).toBe(1)
      expect(result.stderr).toContain(`version ${VERSION_ID} carries no commit SHA as its tag`)
    },
  )

  it('refuses a version whose commit git does not know', async () => {
    await history()
    const unknown = 'f'.repeat(40)

    const result = check(await released(unknown))

    expect(result.status).toBe(1)
    expect(result.stderr).toContain(`names commit ${unknown}, which git does not know`)
  })

  it('refuses a version whose commit has no Worker configuration', async () => {
    await history()
    await writeFile(join(dir, 'README.md'), 'Phon\n')
    git('rm', '-q', CONFIG)
    git('add', 'README.md')
    git('commit', '-q', '-m', 'No Worker here')
    const bare = git('rev-parse', 'HEAD')
    git('checkout', '-q', 'HEAD~1')

    const result = check(await released(bare))

    expect(result.status).toBe(1)
    expect(result.stderr).toContain(bare)
  })

  describe.each([
    ['the checked-out configuration', 'checked out'],
    ["the version's configuration", 'at the version'],
  ])('in %s', (_where, side) => {
    /**
     * A version whose commit holds `text` as its configuration, or the reverse: v2's commit as the
     * version, with `text` checked out. Answers the version file.
     */
    async function withConfig(text) {
      const { v2 } = await history()
      const other = await commitConfig(text, 'Another configuration')
      if (side === 'checked out') return released(v2)
      git('checkout', '-q', v2)
      return released(other)
    }

    it('refuses Durable Objects declared through exports, which it cannot read', async () => {
      const exported = config([], {
        exports: { ChurchRegistry: { type: 'durable-object', storage: 'sqlite' } },
      })

      const result = check(await withConfig(exported))

      expect(result.status).toBe(1)
      expect(result.stderr).toContain('declares Durable Object classes through exports')
    })

    it('refuses a configuration that is not JSONC', async () => {
      const result = check(await withConfig('{ "name": phon-server }'))

      expect(result.status).toBe(2)
      expect(result.stderr).toContain('is not JSONC')
    })
  })

  it('refuses a version file for another version', async () => {
    const { v2 } = await history()
    const file = await versionFile({ 'workers/tag': v2 }, '00000000-0000-4000-8000-000000000000')

    const result = check(file)

    expect(result.status).toBe(2)
    expect(result.stderr).toContain(VERSION_ID)
  })

  it('refuses a version file that is not JSON', async () => {
    await history()
    const file = join(dir, 'version.json')
    await writeFile(file, 'Version not found\n')

    const result = check(file)

    expect(result.status).toBe(2)
    expect(result.stderr).toContain(file)
    expect(result.stderr).toContain('is not valid JSON')
  })

  it('exits 2 naming the config when it cannot read it', async () => {
    const { v2 } = await history()

    const result = check(await released(v2), { config: 'apps/server/missing.jsonc' })

    expect(result.status).toBe(2)
    expect(result.stderr).toContain('check-rollback-target: apps/server/missing.jsonc')
    expect(result.stderr).toContain('ENOENT')
  })

  it('refuses to run without a version ID, a version file and a config', async () => {
    const { v2 } = await history()

    const result = run(['--version-file', await released(v2), '--config', CONFIG])

    expect(result.status).toBe(2)
    expect(result.stderr).toContain('--version-id')
  })
})
