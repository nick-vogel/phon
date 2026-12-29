// The `.pnpmfile.cjs` of a scratch tree whose `node_modules` is a link (`scratch-tree.mjs`). An
// install there would rebuild the packages of the checkout the link points at: `pnpm install` asks
// first, and under `CI=true` it does not ask (pnpm 10.13.1, 2026-12-29).
const CHANGES_PACKAGES = new Set(
  'add approve-builds ci dedupe i import install link ln patch-commit patch-remove prune rb rebuild remove rm un uninstall unlink up update upgrade'.split(
    ' ',
  ),
)
const TAKES_A_VALUE = new Set(['-C', '--dir', '-F', '--filter', '--filter-prod'])

const words = process.argv.slice(2)
const command = words.find((word, i) => !word.startsWith('-') && !TAKES_A_VALUE.has(words[i - 1]))
if (command === undefined || CHANGES_PACKAGES.has(command)) {
  throw new Error(
    'this scratch tree borrows the packages of another checkout, so nothing can be installed here. Make one with `node scripts/scratch-tree.mjs --install`.',
  )
}
