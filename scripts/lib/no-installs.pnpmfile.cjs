// The `.pnpmfile.cjs` of a scratch tree whose `node_modules` is a link (`scratch-tree.mjs`). An
// install there would rebuild the packages of the checkout the link points at: `pnpm install` asks
// first, and under `CI=true` it does not ask (pnpm 10.13.1, 2026-12-29). Only pnpm's own
// `--ignore-pnpmfile` turns this off.
const REFUSAL =
  'this scratch tree borrows the packages of another checkout, so nothing can be installed here. Make one with `node scripts/scratch-tree.mjs --install`.'

const CHANGES_PACKAGES = new Set(
  'add approve-builds ci clean-install dedupe fetch i ic import install install-clean install-test it link ln patch patch-commit patch-remove prune rb rebuild remove rm un uninstall unlink up update upgrade'.split(
    ' ',
  ),
)
const RUNS_ANOTHER = new Set(['run', 'exec', 'dlx', 'test', 't', 'start'])
const RECURSIVE = new Set(['recursive', 'multi', 'm'])

/** Whether a command line changes packages. A word after an option may be that option's value. */
function changesPackages(words) {
  let named = false
  for (const [i, word] of words.entries()) {
    if (word.startsWith('-')) continue
    if (CHANGES_PACKAGES.has(word)) return true
    if (RUNS_ANOTHER.has(word)) return false
    const mayBeValue = i > 0 && words[i - 1].startsWith('-')
    if (RECURSIVE.has(word)) continue
    if (!mayBeValue) return false
    named = true
  }
  return !named
}

// pnpm loads this file for every command, and calls `readPackage` for each one that works out what to
// install, however it is written. The rest, such as `rebuild`, only the command line tells apart.
if (changesPackages(process.argv.slice(2))) throw new Error(REFUSAL)

module.exports = {
  hooks: {
    readPackage() {
      throw new Error(REFUSAL)
    },
  },
}
