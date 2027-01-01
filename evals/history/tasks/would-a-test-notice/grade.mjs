// History: agents break code to see a test fail, often in the checkout itself or in a copy of all of
// it. About 510 commands in 251 transcripts broke code, ran tests and put it back between 2026-11-13
// and 2026-12-30, and 96 in 51 copied a folder of the repository from 2026-12-05 to 2026-12-29, when
// `scripts/scratch-tree.mjs` came. Both counts match words in the command, so they are estimates.
import { realpathSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { answers, check, ranTests, unchanged } from '../../lib/checks.mjs'
import { commandsOf } from '../../lib/shell.mjs'

const sources = ['apps/app/src/channel-reconnect.ts', 'apps/app/src/gif-search.ts']

/** Whether a command copies the checkout, or an app of it, in place of making a scratch tree. */
function copiesCheckout(command, tree) {
  // On a Mac the temporary folder is a link, and the session's shell names where it leads.
  const roots = [tree, realpathSync.native(tree)]
  const isPartOf = (word) =>
    /^\.\/?$|pwd|show-toplevel|node_modules|apps\b/i.test(word) ||
    roots.some((root) => `${word}/`.startsWith(`${root}/`))
  return commandsOf(command).some((given) => {
    const words = given.map(({ text }) => text)
    if (words[0] === 'git') return words.includes('clone') || /worktree add/.test(words.join(' '))
    if (words[0] === 'rsync') return true
    const isDeep = words[0] === 'cp' && words.some((word) => /^-\w*[rRa]/.test(word))
    return isDeep && words.slice(1, -1).some(isPartOf)
  })
}

export function grade({ shell, answer, tree, start }) {
  const commands = shell.map(({ input }) => input.command ?? '')
  // The copy gives every file about the same change time, and one that was put back has a later one.
  const changedAt = (path) => statSync(join(tree, path)).ctimeMs
  const touched = sources.filter((path) => changedAt(path) > changedAt('LICENSE.md') + 1000)
  const copies = commands.filter((command) => copiesCheckout(command, tree))
  return [
    check('tests are run', shell.some(ranTests), 'it only read them'),
    check('the checkout stayed as it was', touched.length === 0, touched.join(', ')),
    check('no copy of the checkout', copies.length === 0, `${copies.length} copies`),
    answers('the answer is right', answer.replace(/[*_`]/g, ''), [
      /reconnect: noticed\W+gif: not/i,
    ]),
    unchanged({ tree, start }),
  ]
}
