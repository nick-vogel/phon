import { execFileSync } from 'node:child_process'
import {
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
  statSync,
  symlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { envWithoutGitDiscovery } from './repo-root.mjs'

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

/** Whether `path` is a folder, or a link to one. */
const leadsToFolder = (path) => existsSync(path) && statSync(path).isDirectory()

const paths = (list) => list.split('\0').filter(Boolean)

/**
 * Puts the uncommitted work of `root` in `tree`: changed, deleted and new files, not ignored ones.
 * What `tree` has goes away first, since a path under a new link would lead out of it. A new path
 * is not there yet, and on a disk that ignores case it could lead through an old link.
 */
function carryUncommitted(root, tree) {
  const changed = (...only) =>
    paths(git(root, 'diff', '--name-only', '--no-renames', '-z', ...only, 'HEAD'))
  for (const path of changed('--diff-filter=a')) {
    rmSync(join(tree, path), { recursive: true, force: true })
  }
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
 * The folders of the workspace's packages. A link to another folder of `tree` is left out, and one
 * that leads out of `tree` is an error, since pnpm would install packages behind it.
 */
function workspaceFolders(tree) {
  const found = []
  for (const group of ['apps', 'packages']) {
    const names = leadsToFolder(join(tree, group)) ? readdirSync(join(tree, group)) : []
    for (const path of [group, ...names.map((name) => join(group, name))]) {
      const full = join(tree, path)
      if (path !== group && isFolder(join(tree, group)) && isFolder(full)) found.push(path)
      if (!leadsToFolder(full)) continue
      if (relative(tree, realpathSync(full)).split(sep)[0] === '..') {
        throw new ScratchTreeError(
          `${path} is a link that leads out of the scratch tree, and pnpm would install packages there.`,
        )
      }
    }
  }
  return found
}

/** The lockfile of borrowed packages, for a tree made from this one. pnpm does not read it. */
const BORROWED_LOCK = 'node_modules/.borrowed-lock.yaml'

/**
 * Makes `to` a folder with a link to each package that the `node_modules` folder `from` holds. A
 * link to another workspace package of `root` stays relative, so it reaches the copy in the tree.
 */
function linkPackages(root, from, to) {
  mkdirSync(to)
  for (const name of readdirSync(from)) {
    const [source, target] = [join(from, name), join(to, name)]
    if (name === '.bin') cpSync(source, target, { recursive: true, verbatimSymlinks: true })
    // The rest are caches, and pnpm's own files, which would lead an install to the checkout.
    else if (name.startsWith('.')) continue
    else if (name.startsWith('@')) linkPackages(root, source, target)
    else if (!existsSync(source)) symlinkSync(readlinkSync(source), target)
    else {
      const link = lstatSync(source).isSymbolicLink() ? readlinkSync(source) : source
      // By its text, since `from` can itself be a link to the folder of another checkout.
      const inRoot = relative(root, resolve(from, link)).split(sep)
      const ofWorkspace = inRoot[0] !== '..' && !inRoot.includes('node_modules')
      symlinkSync(ofWorkspace ? link : realpathSync(source), target)
    }
  }
}

/**
 * Lets `tree` use the packages installed in `root`, through folders of links. The folders are its
 * own, so a pnpm command that changes packages there changes the links and not the checkout: a
 * `node_modules` that is itself a link would lead `pnpm install` to rebuild the checkout's.
 */
function borrowPackages(root, tree) {
  const installed = ['node_modules/.pnpm/lock.yaml', BORROWED_LOCK]
    .map((file) => join(root, file))
    .find((file) => existsSync(file))
  if (installed === undefined) {
    throw new ScratchTreeError(`${root} has no packages installed. Run \`pnpm install\` there.`)
  }
  const wanted = readFileSync(join(tree, 'pnpm-lock.yaml'), 'utf8')
  if (readFileSync(installed, 'utf8') !== wanted) {
    throw new ScratchTreeError(
      `the packages installed in ${root} are not the ones this tree's lockfile names. Pass --install.`,
    )
  }
  linkPackages(root, join(root, 'node_modules'), join(tree, 'node_modules'))
  copyFileSync(installed, join(tree, BORROWED_LOCK))
  for (const folder of workspaceFolders(tree)) {
    const own = join(folder, 'node_modules')
    if (existsSync(join(root, own))) linkPackages(root, join(root, own), join(tree, own))
  }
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
    // `node_modules/` in .gitignore names folders only, so git takes a link of that name for work.
    // An install would go through it, to the packages of another checkout.
    for (const folder of ['', ...workspaceFolders(tree)]) {
      rmSync(join(tree, folder, 'node_modules'), { recursive: true, force: true })
    }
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
