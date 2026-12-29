import { execFile } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { gitIn, initScratchRepo } from './scratch-repo.mjs'
import { makeScratchTree, ScratchTreeError } from './scratch-tree.mjs'

const LOCK = "lockfileVersion: '9.0'\n\nimporters:\n\n  .: {}\n"

let root
/** Where this test's scratch trees go, away from the ones other checkouts make. */
let trees

function put(file, text) {
  mkdirSync(dirname(join(root, file)), { recursive: true })
  writeFileSync(join(root, file), text)
}

/** Runs pnpm in a folder of `tree`, as CI does: without asking before it rebuilds the packages. */
function pnpm(tree, folder, line) {
  const options = { cwd: join(tree, folder), env: { ...process.env, CI: 'true' } }
  return new Promise((resolve) => {
    execFile('pnpm', line.split(' '), options, (error, stdout, stderr) => {
      resolve({ folder, line, code: error?.code ?? 0, output: stdout + stderr })
    })
  })
}

/** Each path in `folder` with what it is: a file's text, or where a link leads. */
function everythingIn(folder) {
  return readdirSync(folder, { recursive: true })
    .toSorted()
    .map((name) => {
      const path = join(folder, name)
      const found = lstatSync(path)
      if (found.isSymbolicLink()) return [name, readlinkSync(path)]
      return [name, found.isFile() ? readFileSync(path, 'utf8') : 'folder']
    })
}

const scratch = (options) => makeScratchTree(root, options)
const text = (...file) => readFileSync(join(...file), 'utf8')

// Each test starts git many times, which takes seconds on a loaded machine.
describe('a scratch tree', { timeout: 30_000 }, () => {
  /** A checkout with one app, one package the app links to, and packages installed. */
  beforeEach(async () => {
    root = realpathSync(await initScratchRepo('scratch-tree-'))
    trees = join(root, '.git/trees')
    mkdirSync(trees)
    vi.stubEnv('TMPDIR', trees)
    put('.gitignore', 'node_modules/\n.env\n')
    put('package.json', '{ "name": "scratch", "private": true }\n')
    put('pnpm-lock.yaml', LOCK)
    put('apps/server/index.js', 'one\n')
    put('apps/server/old.js', 'old\n')
    put('packages/types/index.js', 'types\n')
    put('docs/index.md', 'docs\n')
    gitIn(root, 'add', '.')
    gitIn(root, 'commit', '-q', '-m', 'First commit')
    gitIn(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
    put('node_modules/.pnpm/lock.yaml', LOCK)
    put('node_modules/.pnpm/tool@1/node_modules/@scope/tool/index.js', 'tool\n')
    put('node_modules/.modules.yaml', '{}\n')
    mkdirSync(join(root, 'node_modules/@scope'))
    symlinkSync('../.pnpm/tool@1/node_modules/@scope/tool', join(root, 'node_modules/@scope/tool'))
    put('node_modules/.bin/tool', 'run tool\n')
    put('apps/server/node_modules/.vite/results.json', '{}')
    mkdirSync(join(root, 'apps/server/node_modules/@scope'))
    symlinkSync(
      '../../../../node_modules/.pnpm/tool@1/node_modules/@scope/tool',
      join(root, 'apps/server/node_modules/@scope/tool'),
    )
    symlinkSync('../../../packages/types', join(root, 'apps/server/node_modules/types'))
  }, 30_000)
  afterEach(() => {
    vi.unstubAllEnvs()
    rmSync(root, { recursive: true, force: true })
  })

  it('holds the uncommitted work of the checkout, and none of its ignored files', () => {
    put('apps/server/index.js', 'two\n')
    gitIn(root, 'add', '.')
    put('apps/server/index.js', 'three\n')
    put('apps/server/new file.js', 'new\n')
    put('.env', 'SECRET=1\n')
    rmSync(join(root, 'apps/server/old.js'))

    const tree = scratch()
    expect(text(tree, 'apps/server/index.js')).toBe('three\n')
    expect(text(tree, 'apps/server/new file.js')).toBe('new\n')
    expect(existsSync(join(tree, 'apps/server/old.js'))).toBe(false)
    expect(existsSync(join(tree, '.env'))).toBe(false)
  })

  it('leaves ignored files behind in a folder that took the place of a file, and in another repository', () => {
    rmSync(join(root, 'apps/server/index.js'))
    put('apps/server/index.js/main.js', 'main\n')
    put('apps/server/index.js/.env', 'SECRET=1\n')
    put('clone/.env', 'SECRET=1\n')
    gitIn(join(root, 'clone'), 'init', '-q')

    const tree = scratch()
    expect(text(tree, 'apps/server/index.js/main.js')).toBe('main\n')
    expect(existsSync(join(tree, 'apps/server/index.js/.env'))).toBe(false)
    expect(existsSync(join(tree, 'clone/.env'))).toBe(false)
  })

  it.each(['staged', 'unstaged'])(
    'holds a %s link as a link, wherever it leads, and touches nothing behind it',
    (how) => {
      symlinkSync('nowhere', join(root, 'broken'))
      put('.git/elsewhere/index.js', 'elsewhere\n')
      rmSync(join(root, 'docs'), { recursive: true })
      symlinkSync(join(root, '.git/elsewhere'), join(root, 'docs'))
      if (how === 'staged') gitIn(root, 'add', '.')
      const before = everythingIn(join(root, '.git/elsewhere'))

      const tree = scratch()
      expect(readlinkSync(join(tree, 'broken'))).toBe('nowhere')
      expect(readlinkSync(join(tree, 'docs'))).toBe(join(root, '.git/elsewhere'))
      expect(everythingIn(join(root, '.git/elsewhere'))).toEqual(before)
    },
  )

  // pnpm installs through such a link, in the tree and out of it.
  it.each([
    ['packages/types', false],
    ['packages/types', true],
    ['packages', false],
    ['packages', true],
  ])('refuses a checkout whose %s leads out of it, with install %s', (folder, install) => {
    put('.git/elsewhere/package.json', '{}\n')
    put('.git/elsewhere/node_modules/.bin/tool', '')
    rmSync(join(root, folder), { recursive: true })
    symlinkSync(join(root, '.git/elsewhere'), join(root, folder))
    const before = everythingIn(join(root, '.git/elsewhere'))

    expect(() => scratch({ install })).toThrow(ScratchTreeError)
    expect(everythingIn(join(root, '.git/elsewhere'))).toEqual(before)
    expect(readdirSync(trees)).toEqual([])
  })

  it('refuses a folder of packages that leads out of it and is still empty', () => {
    mkdirSync(join(root, '.git/empty'))
    rmSync(join(root, 'packages'), { recursive: true })
    symlinkSync(join(root, '.git/empty'), join(root, 'packages'))
    expect(() => scratch()).toThrow(ScratchTreeError)
  })

  it('refuses a package that leads out of the checkout behind a folder of packages that is a link', () => {
    put('.git/elsewhere/package.json', '{}\n')
    renameSync(join(root, 'packages'), join(root, 'libs'))
    symlinkSync('libs', join(root, 'packages'))
    put('libs/types/node_modules/.bin/tool', 'run tool\n')
    expect(text(scratch(), 'packages/types/node_modules/.bin/tool')).toBe('run tool\n')

    symlinkSync(join(root, '.git/elsewhere'), join(root, 'libs/out'))
    expect(() => scratch()).toThrow(ScratchTreeError)
  })

  it('borrows once for a folder of packages that two names lead to', () => {
    put('apps/server/node_modules/.bin/tool', 'run tool\n')
    rmSync(join(root, 'packages'), { recursive: true })
    symlinkSync('apps', join(root, 'packages'))
    expect(text(scratch(), 'packages/server/node_modules/.bin/tool')).toBe('run tool\n')
  })

  it('borrows for a package that only a link in the workspace leads to', () => {
    put('libs/tool/node_modules/.bin/tool', 'run tool\n')
    put('libs/tool/index.js', 'tool\n')
    symlinkSync('../libs/tool', join(root, 'packages/tool'))
    expect(text(scratch(), 'packages/tool/node_modules/.bin/tool')).toBe('run tool\n')
  })

  it('takes a package folder that leads to another one in the checkout, or nowhere, and a file that leads out', () => {
    put('packages/types/node_modules/.bin/tool', 'run tool\n')
    symlinkSync('types', join(root, 'packages/alias'))
    symlinkSync('gone', join(root, 'packages/broken'))
    put('.git/notes.md', 'notes\n')
    symlinkSync(join(root, '.git/notes.md'), join(root, 'packages/notes.md'))
    const tree = scratch()
    expect(readlinkSync(join(tree, 'packages/alias'))).toBe('types')
    expect(readlinkSync(join(tree, 'packages/broken'))).toBe('gone')
    expect(text(tree, 'packages/notes.md')).toBe('notes\n')
    expect(text(tree, 'packages/types/node_modules/.bin/tool')).toBe('run tool\n')
  })

  // On a disk that ignores case, the new folder's path leads through the link.
  it('deletes nothing behind a link that became a folder with other capitals', () => {
    put('.git/elsewhere/index.js', 'elsewhere\n')
    symlinkSync(join(root, '.git/elsewhere'), join(root, 'lib'))
    gitIn(root, 'add', '.')
    gitIn(root, 'commit', '-q', '-m', 'Link')
    gitIn(root, 'rm', '-q', 'lib')
    put('Lib/index.js', 'own\n')
    gitIn(root, 'add', '.')

    const tree = scratch()
    expect(text(root, '.git/elsewhere/index.js')).toBe('elsewhere\n')
    expect(lstatSync(join(tree, 'Lib')).isDirectory()).toBe(true)
    expect(text(tree, 'Lib/index.js')).toBe('own\n')
  })

  it('holds a commit alone when one is named', () => {
    put('apps/server/index.js', 'two\n')
    const tree = scratch({ at: 'origin/main' })
    expect(text(tree, 'apps/server/index.js')).toBe('one\n')
    expect(gitIn(tree, 'status', '--porcelain')).toBe('')
  })

  it('takes a change without changing the checkout', () => {
    const tree = scratch()
    writeFileSync(join(tree, 'apps/server/index.js'), 'broken\n')
    gitIn(tree, 'add', '.')
    expect(text(root, 'apps/server/index.js')).toBe('one\n')
    expect(gitIn(root, 'status', '--porcelain')).toBe('')
  })

  it("links the installed packages, and reaches its own copy of the workspace's", () => {
    const tree = scratch()
    for (const folder of ['node_modules', 'apps/server/node_modules']) {
      expect(text(tree, folder, '@scope/tool/index.js')).toBe('tool\n')
    }
    // Nothing of pnpm's own, so an install there starts from nothing. The commands are copies.
    expect(readdirSync(join(tree, 'node_modules')).toSorted()).toEqual([
      '.bin',
      '.borrowed-lock.yaml',
      '@scope',
    ])
    writeFileSync(join(tree, 'node_modules/.bin/tool'), 'changed\n')
    expect(text(root, 'node_modules/.bin/tool')).toBe('run tool\n')
    writeFileSync(join(tree, 'packages/types/index.js'), 'changed types\n')
    expect(text(tree, 'apps/server/node_modules/types/index.js')).toBe('changed types\n')
    expect(existsSync(join(tree, 'apps/server/node_modules/.vite'))).toBe(false)
  })

  it('can be made when a workspace package that others link to is gone', () => {
    rmSync(join(root, 'packages/types'), { recursive: true })
    const tree = scratch()
    expect(readlinkSync(join(tree, 'apps/server/node_modules/types'))).toBe(
      '../../../packages/types',
    )
  })

  // `node_modules/` in .gitignore names folders only, so git takes such a link for new work.
  it('has folders of its own where the checkout has a link to the packages of another', () => {
    renameSync(join(root, 'node_modules'), join(root, '.git/installed'))
    symlinkSync(join(root, '.git/installed'), join(root, 'node_modules'))
    const before = everythingIn(join(root, '.git/installed'))

    const tree = scratch()
    expect(lstatSync(join(tree, 'node_modules')).isDirectory()).toBe(true)
    expect(text(tree, 'node_modules/@scope/tool/index.js')).toBe('tool\n')
    expect(everythingIn(join(root, '.git/installed'))).toEqual(before)
  })

  it("reaches its own copy of the workspace's where an app has a link to the packages of another", () => {
    const other = `${root}-other`
    onTestFinished(() => rmSync(other, { recursive: true, force: true }))
    mkdirSync(join(other, 'apps/server'), { recursive: true })
    mkdirSync(join(other, 'packages/types'), { recursive: true })
    writeFileSync(join(other, 'packages/types/index.js'), 'types of the other\n')
    renameSync(join(root, 'node_modules'), join(other, 'node_modules'))
    renameSync(join(root, 'apps/server/node_modules'), join(other, 'apps/server/node_modules'))
    symlinkSync(join(other, 'node_modules'), join(root, 'node_modules'))
    symlinkSync(join(other, 'apps/server/node_modules'), join(root, 'apps/server/node_modules'))

    const tree = scratch()
    expect(text(tree, 'apps/server/node_modules/@scope/tool/index.js')).toBe('tool\n')
    writeFileSync(join(tree, 'packages/types/index.js'), 'changed types\n')
    expect(text(tree, 'apps/server/node_modules/types/index.js')).toBe('changed types\n')
  })

  it('can be made from another scratch tree', () => {
    const tree = scratch()
    writeFileSync(join(tree, 'apps/server/index.js'), 'again\n')
    const second = makeScratchTree(tree)
    expect(text(second, 'apps/server/index.js')).toBe('again\n')
    expect(realpathSync(join(second, 'node_modules/@scope/tool'))).toBe(
      join(root, 'node_modules/.pnpm/tool@1/node_modules/@scope/tool'),
    )
    expect(realpathSync(join(second, 'apps/server/node_modules/types'))).toBe(
      join(second, 'packages/types'),
    )
  })

  it('needs `install` to be made from a tree where pnpm installed for one folder alone', async () => {
    put('pnpm-workspace.yaml', 'packages:\n  - "apps/*"\n')
    put('.npmrc', 'shared-workspace-lockfile=true\n')
    put('vendor/lib/package.json', '{ "name": "lib", "version": "1.0.0" }\n')
    put(
      'apps/server/package.json',
      '{ "name": "@scratch/server", "dependencies": { "lib": "file:../../vendor/lib" } }\n',
    )
    for (const folder of ['node_modules', 'apps/server/node_modules']) {
      rmSync(join(root, folder), { recursive: true })
    }
    const install = await pnpm(root, '.', 'install --offline --no-frozen-lockfile')
    expect(install).toMatchObject({ code: 0 })
    const first = scratch()
    expect(await pnpm(first, '.', 'prune')).toMatchObject({ code: 0 })

    expect(() => makeScratchTree(first)).toThrow(/Pass --install/)
    const second = makeScratchTree(first, { install: true })
    expect(text(second, 'apps/server/node_modules/lib/package.json')).toContain('1.0.0')
  })

  it("knows the checkout's origin/main, and cannot push to the checkout", () => {
    gitIn(root, 'checkout', '-q', '-b', 'work')
    put('apps/server/index.js', 'work\n')
    gitIn(root, 'commit', '-q', '-am', 'Work')
    gitIn(root, 'branch', '-qf', 'main', 'work')

    const tree = scratch()
    expect(gitIn(tree, 'rev-parse', 'origin/main')).toBe(gitIn(root, 'rev-parse', 'work~1'))
    expect(() => gitIn(tree, 'push', 'origin', 'HEAD:refs/heads/from-scratch')).toThrow()
    expect(gitIn(root, 'branch', '--list', 'from-scratch')).toBe('')
  })

  it('refuses packages that are not the ones its lockfile names, and leaves nothing behind', () => {
    put('node_modules/.pnpm/lock.yaml', `${LOCK}packages: {}\n`)
    expect(() => scratch()).toThrow(/Pass --install/)
    rmSync(join(root, 'node_modules'), { recursive: true })
    expect(() => scratch()).toThrow(/no packages installed/)
    expect(() => scratch({ at: 'no-such-commit' })).toThrow()
    expect(readdirSync(trees)).toEqual([])
  })

  it('gets packages of its own with `install`, whatever the checkout has installed', () => {
    rmSync(join(root, 'node_modules'), { recursive: true })
    const tree = scratch({ install: true })
    expect(existsSync(join(tree, '.pnpmfile.cjs'))).toBe(false)
    expect(lstatSync(join(tree, 'node_modules')).isDirectory()).toBe(true)
    expect(existsSync(join(root, 'node_modules'))).toBe(false)
  })

  it.each(['true', undefined])(
    'gets packages of its own where the checkout has links to those of another, with CI=%s',
    (ci) => {
      vi.stubEnv('CI', ci)
      put('pnpm-workspace.yaml', 'packages:\n  - "apps/*"\n')
      put('apps/server/package.json', '{ "name": "@scratch/server" }\n')
      put('pnpm-lock.yaml', `${LOCK}\n  apps/server: {}\n`)
      for (const folder of ['', 'apps/server']) {
        const away = join(root, '.git/other', folder)
        mkdirSync(away, { recursive: true })
        renameSync(join(root, folder, 'node_modules'), join(away, 'node_modules'))
        symlinkSync(join(away, 'node_modules'), join(root, folder, 'node_modules'))
      }
      const before = everythingIn(join(root, '.git/other'))

      const tree = scratch({ install: true })
      expect(everythingIn(join(root, '.git/other'))).toEqual(before)
      expect(lstatSync(join(tree, 'node_modules')).isDirectory()).toBe(true)
      const own = lstatSync(join(tree, 'apps/server/node_modules'), { throwIfNoEntry: false })
      expect(own?.isSymbolicLink() ?? false).toBe(false)
    },
  )

  it('runs pnpm commands that change packages, and leaves the packages of the checkout alone', async () => {
    put('pnpm-workspace.yaml', 'packages:\n  - "apps/*"\n')
    put('apps/server/package.json', '{ "name": "@scratch/server" }\n')
    const before = everythingIn(join(root, 'node_modules'))
    const beforeApp = everythingIn(join(root, 'apps/server/node_modules'))
    // One tree each, since a first install could hide what the second does to the checkout.
    const commands = [
      ['.', 'install --offline'],
      ['.', 'recursive install --offline'],
      ['.', '-s rebuild'],
      ['apps/server', 'up --offline'],
      ['apps/server', 'prune'],
    ]
    const results = await Promise.all(
      commands.map(([folder, line]) => pnpm(scratch(), folder, line)),
    )
    expect(results.filter(({ code }) => code !== 0)).toEqual([])
    expect(everythingIn(join(root, 'node_modules'))).toEqual(before)
    expect(everythingIn(join(root, 'apps/server/node_modules'))).toEqual(beforeApp)
  })
})
