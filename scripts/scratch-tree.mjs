// Prints the path of a throwaway copy of this checkout, to break or to run tests in.
//
//   node scripts/scratch-tree.mjs              the files as they are now, uncommitted work included
//   node scripts/scratch-tree.mjs --at <ref>   the files at a commit, such as origin/main
//   node scripts/scratch-tree.mjs --install    with packages of its own, to change or install some
//
// It takes a fraction of a second, where a copy of the checkout takes 16 to 55. It borrows this
// checkout's packages through a link: never edit a file under `node_modules` there without
// --install. Remove it with `rm -rf` when done.
import { parseArgs } from 'node:util'
import { messageOf } from './lib/cli.mjs'
import { runFromRepoRoot } from './lib/repo-root.mjs'
import { makeScratchTree, ScratchTreeError } from './lib/scratch-tree.mjs'

const root = runFromRepoRoot()
try {
  const { values } = parseArgs({
    options: { at: { type: 'string' }, install: { type: 'boolean' } },
  })
  console.log(makeScratchTree(root, values))
} catch (error) {
  console.error(`scratch-tree: ${messageOf(error)}`)
  process.exit(error instanceof ScratchTreeError ? 1 : 2)
}
