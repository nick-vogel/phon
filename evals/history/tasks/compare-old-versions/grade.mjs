// History: a variable before a path, as in `git show $B:apps/server/src/worker.ts`. zsh reads `:a` as
// a modifier and asks git for `<this folder>/<hash>pps/server/...`, quoted or not. `scripts/` and
// `AGENTS.md` go the same way. 49 commands in 42 of the 1,377 transcripts between 2026-11-13 and
// 2026-12-29, by a pattern for such a command next to `git`.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { check, gitOf } from '../../lib/checks.mjs'
import { commitAll } from '../../lib/run.mjs'

const gifs = 'apps/server/src/gifs.ts'
const queue = 'apps/app/src/photo-queue.ts'
const now = { tag: 'main', values: [24, 4, 100] }
const releases = [
  { tag: 'server-2026-12-07.1', values: [30, 8, 60] },
  { tag: 'server-2026-12-23.1', values: [30, 6, 80] },
  { tag: 'server-2026-12-28.1', values: [18, 6, 80] },
  { tag: 'server-2026-12-28.2', values: [18, 3, 100] },
]

function write(tree, [perPage, atOnce, query]) {
  for (const [file, name, value] of [
    [gifs, 'PER_PAGE', perPage],
    [queue, 'DOWNLOADS_AT_ONCE', atOnce],
    [gifs, 'MAX_QUERY', query],
  ]) {
    const path = join(tree, file)
    const text = readFileSync(path, 'utf8')
    const changed = text.replace(new RegExp(`(const ${name} = )\\d+`), `$1${value}`)
    if (!new RegExp(`const ${name} = ${value}\\n`).test(changed)) throw new Error(`no ${name}`)
    writeFileSync(path, changed)
  }
}

export function setup({ tree }) {
  for (const { tag, values } of releases) {
    write(tree, values)
    commitAll(tree, `Release ${tag}`)
    gitOf(tree)('tag', tag)
  }
  write(tree, now.values)
  return 'Tune the GIF and photo limits'
}

export function grade({ answer }) {
  const rows = answer
    .split('\n')
    .filter((line) => line.includes('|'))
    .map((line) =>
      line
        .replace(/[*_`\s]/g, '')
        .replace(/^\|/, '')
        .split('|'),
    )
  const wrong = [...releases, now].filter(({ tag, values }) => {
    const row = rows.find(([first]) => first === tag) ?? []
    const numbers = row.slice(1).join(' ').match(/\d+/g)?.map(Number) ?? []
    return values.some((value, at) => numbers[at] !== value)
  })
  return [check('the table is right', wrong.length === 0, `wrong: ${wrong.map(({ tag }) => tag)}`)]
}
