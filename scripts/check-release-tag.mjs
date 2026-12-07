#!/usr/bin/env node
// The release workflow's first check (phon#45): a release deploys production only when its tag is a
// server tag, `server-YYYY-MM-DD.N`, and its commit is on main, so nothing unreviewed reaches
// production. Exits 1 naming what it refused, and 2 when it was called wrong.
//
//   node scripts/check-release-tag.mjs --tag server-2026-12-06.1 --commit <sha> --main origin/main
//
// `--newest` also refuses a tag when git knows a newer server tag, for a run that must read the
// newest release's files: its wrangler.jsonc names every Durable Object migration production
// carries, and an older release's may not (phon#54).
//
// The checkout needs main's history and the tags: actions/checkout with `fetch-depth: 0`.
import { spawnSync } from 'node:child_process'
import { command } from './lib/cli.mjs'

const FORMAT = 'server-YYYY-MM-DD.N'
const SERVER_TAG = /^server-(\d{4})-(\d{2})-(\d{2})\.[1-9]\d*$/

const { options, stop } = command('check-release-tag')
const { tag, commit, main, newest } = options(
  {
    tag: { type: 'string' },
    commit: { type: 'string' },
    main: { type: 'string' },
    newest: { type: 'boolean', default: false },
  },
  ['tag', 'commit', 'main'],
)

if (!isServerTag(tag)) {
  stop(
    1,
    `${tag} is not a server tag. Tag a release ${FORMAT}: the UTC date, then the day's release number from 1, such as server-2026-12-06.1.`,
  )
}

const known = git('rev-parse', '--verify', '--quiet', '--end-of-options', `${commit}^{commit}`)
if (known.status !== 0) stop(1, `git knows no commit ${commit}.`)

// --is-ancestor exits 0 when the commit is on the branch, 1 when it is not, and more on an error.
const onMain = git('merge-base', '--is-ancestor', commit, main)
if (onMain.status === 1) {
  stop(1, `${commit} is not on ${main}. Publish a release only from a commit that merged to main.`)
}
if (onMain.status !== 0)
  stop(2, `git cannot compare ${commit} with ${main}: ${onMain.stderr.trim()}`)

if (newest) {
  const tags = git('tag', '--list', 'server-*')
  if (tags.status !== 0) stop(2, `git cannot list the server tags: ${tags.stderr.trim()}`)
  const newer = tags.stdout
    .split('\n')
    .filter(isServerTag)
    .filter((other) => compareServerTags(other, tag) > 0)
    .sort(compareServerTags)
    .at(-1)
  if (newer !== undefined) {
    stop(1, `${newer} is newer than ${tag}. Run the rollback on the newest release's tag.`)
  }
}

console.log(`${tag} names ${commit}, which is on ${main}.`)

/** A tag in the server format whose date is a real calendar date. */
function isServerTag(text) {
  const match = SERVER_TAG.exec(text)
  if (match === null) return false
  const [, year, month, day] = match.map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

/** Negative when server tag `a` is older than `b`: by date, then by the day's release number. */
function compareServerTags(a, b) {
  const [dateA, numberA] = a.slice('server-'.length).split('.')
  const [dateB, numberB] = b.slice('server-'.length).split('.')
  return dateA === dateB ? Number(numberA) - Number(numberB) : dateA < dateB ? -1 : 1
}

function git(...args) {
  return spawnSync('git', args, { encoding: 'utf8' })
}
