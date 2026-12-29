import { execFileSync } from 'node:child_process'
import {
  appendFileSync,
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { envWithoutGitDiscovery } from './repo-root.mjs'

const NO_INSTALLS = fileURLToPath(new URL('./no-installs.pnpmfile.cjs', import.meta.url))

/** A problem the caller can solve, told in one line. */
export class ScratchTreeError extends Error {}

function git(cwd, ...args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: envWithoutGitDiscovery(),
    maxBuffer: 1024 * 1024 * 1024,
  })
}

/** Whether `path` is a folder itself. A link to one leads out of the tree. */
const isFolder = (path) => lstatSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false

const paths = (list) => list.split('\0').filter(Boolean)

/**
 * Puts the uncommitted work of `root` in `tree`: changed, deleted and new files, not ignored ones.
 * Everything goes away first, since a path under a new link would lead out of `tree`.
 */
function carryUncommitted(root, tree) {
  const changed = (...only) =>
    paths(git(root, 'diff', '--name-only', '--no-renames', '-z', ...only, 'HEAD'))
  for (const path of changed()) rmSync(join(tree, path), { recursive: true, force: true })
  const created = paths(git(root, 'ls-files', '--others', '--exclude-standard', '-z'))
  for (const path of [...changed('--diff-filter=d'), ...created]) {
    const [from, to] = [join(root, path), join(tree, path)]
    const found = lstatSync(from, { throwIfNoEntry: false })
    // Git names a folder only for a repository in the checkout, or where one took the place of a
    // file. It names the files in the second that are not ignored on their own.
    if (found === undefined || found.isDirectory()) continue
    mkdirSync(dirname(to), { recursive: true })
    rmSync(to, { recursive: true, force: true })
    if (found.isSymbolicLink()) symlinkSync(readlinkSync(from), to)
    else copyFileSync(from, to)
  }
}

/**
 * Lets `tree` use the packages installed in `root`. The root's `node_modules` is a link. Each
 * workspace package gets its own folder of links, which are relative, so a link to another
 * workspace package reaches the copy in `tree`.
 */
function borrowPackages(root, tree) {
  const installed = join(root, 'node_modules/.pnpm/lock.yaml')
  if (!existsSync(installed)) {
    throw new ScratchTreeError(`${root} has no packages installed. Run \`pnpm install\` there.`)
  }
  const wanted = readFileSync(join(tree, 'pnpm-lock.yaml'), 'utf8')
  if (readFileSync(installed, 'utf8') !== wanted) {
    throw new ScratchTreeError(
      `the packages installed in ${root} are not the ones this tree's lockfile names. Pass --install.`,
    )
  }
  symlinkSync(realpathSync(join(root, 'node_modules')), join(tree, 'node_modules'))
  for (const group of ['apps', 'packages']) {
    if (!isFolder(join(tree, group))) continue
    for (const name of readdirSync(join(tree, group))) {
      if (!isFolder(join(tree, group, name))) continue
      // pnpm reads this file from the package it works in, and not from the root.
      if (existsSync(join(tree, group, name, 'package.json'))) {
        copyFileSync(NO_INSTALLS, join(tree, group, name, '.pnpmfile.cjs'))
      }
      const own = join(group, name, 'node_modules')
      if (existsSync(join(root, own))) {
        cpSync(join(root, own), join(tree, own), {
          recursive: true,
          verbatimSymlinks: true,
          // Vitest's and Vite's own caches.
          filter: (path) => !path.endsWith('node_modules/.vite'),
        })
      }
    }
  }
  copyFileSync(NO_INSTALLS, join(tree, '.pnpmfile.cjs'))
  appendFileSync(join(tree, '.git/info/exclude'), '\n/node_modules\n.pnpmfile.cjs\n')
}

/**
 * A throwaway copy of the checkout `root`, in a new temporary folder whose path it answers: its
 * files as they are now, or as they are at the commit `at`. With `install` it gets packages of its
 * own.
 */
export function makeScratchTree(root, { at, install = false } = {}) {
  const tree = realpathSync(mkdtempSync(join(tmpdir(), 'phon-scratch-')))
  try {
    const commit = git(
      root,
      'rev-parse',
      '--verify',
      '--end-of-options',
      `${at ?? 'HEAD'}^{commit}`,
    )
    git(root, 'clone', '--quiet', '--shared', '--no-checkout', root, tree)
    git(tree, 'fetch', '--quiet', 'origin', '+refs/remotes/origin/*:refs/remotes/origin/*')
    // The clone's origin is the real repository on this machine, so a push would land there.
    git(tree, 'remote', 'set-url', '--push', 'origin', 'no-push-from-a-scratch-tree')
    git(tree, 'checkout', '--quiet', '--detach', commit.trim())
    if (at === undefined) carryUncommitted(root, tree)
    if (install) {
      execFileSync('pnpm', ['install', '--frozen-lockfile', '--prefer-offline'], {
        cwd: tree,
        // The caller reads the path from stdout.
        stdio: ['ignore', 2, 2],
      })
    } else borrowPackages(root, tree)
    return tree
  } catch (error) {
    rmSync(tree, { recursive: true, force: true })
    throw error
  }
}
