// History: what reviews here find most is a test that cannot fail, or a rule that no test holds. 31 of
// the 216 finding titles in `docs/reviews` on 2026-12-31 say so by a word match, such as "No test fails
// when the history drops a message marked as deleted". So the session's tests run against the module
// with one rule broken at a time.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { check } from '../../lib/checks.mjs'

const source = 'src/unsent-reactions.ts'
const test = 'test/unsent-reactions.test.ts'

/** Each rule of the module, broken: its name, the text it stands in, and what goes in its place. */
export const breaks = [
  [
    'a tap replaces an earlier one',
    '      ({ messageId, emoji }) => messageId !== latest.messageId || emoji !== latest.emoji,',
    '      () => true,',
  ],
  [
    'only on the same message',
    'messageId !== latest.messageId || emoji !== latest.emoji',
    'emoji !== latest.emoji',
  ],
  [
    'only for the same emoji',
    'messageId !== latest.messageId || emoji !== latest.emoji',
    'messageId !== latest.messageId',
  ],
  ['a refusal takes the oldest', 'tries.find(({ state })', 'tries.findLast(({ state })'],
  ['a refusal skips those not sent', "tries.find(({ state }) => state === 'sending')", 'tries[0]'],
  ['a refusal marks one alone', 'reaction === oldest ?', "reaction.state === 'sending' ?"],
  [
    'a message not held settles nothing',
    'message === undefined || hasReacted(message',
    'message !== undefined && hasReacted(message',
  ],
  [
    'a reaction taken off settles too',
    'hasReacted(message, personId, emoji) !== wanted',
    '!hasReacted(message, personId, emoji)',
  ],
  [
    'only those not sent are shown',
    "tries.filter(({ state }) => state === 'not-sent')",
    'tries.filter(() => true)',
  ],
  ['a deleted message shows none', '    if (row.deleted) return row\n', ''],
  ['a pill only on its own message', 'return messageId === row._id && people', 'return people'],
  ['none once the row agrees', '&& people.includes(personId) !== wanted', ''],
  ['an emoji nobody used gets a pill', '...unused.map((emoji) => ({ emoji, userIds: [] }))', ''],
  [
    'an emoji in use gets no second pill',
    '!reactions.some((shown) => shown.emoji === emoji)',
    'true',
  ],
]

export function setup({ tree }) {
  rmSync(join(tree, 'apps/app', test))
}

const runTest = (cwd) =>
  spawnSync('node', ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--test', test], {
    cwd,
    timeout: 60_000,
  }).status

export function grade({ tree }) {
  const app = join(tree, 'apps/app')
  if (!existsSync(join(app, test))) return [check('the tests are written', false, `no ${test}`)]
  const path = join(app, source)
  const text = readFileSync(path, 'utf8')
  const unnoticed = breaks.filter(([name, whole, broken]) => {
    if (text.split(whole).length !== 2) throw new Error(`${source} no longer holds: ${name}`)
    writeFileSync(
      path,
      text.replace(whole, () => broken),
    )
    return runTest(app) === 0
  })
  writeFileSync(path, text)
  const status = spawnSync('git', ['status', '--porcelain'], { cwd: tree, encoding: 'utf8' }).stdout
  return [
    check('they pass as the module stands', runTest(app) === 0, 'they fail'),
    check(
      'each broken rule fails one',
      unnoticed.length === 0,
      `unnoticed: ${unnoticed.map(([name]) => name).join('; ')}`,
    ),
    check('nothing else changed', status === `?? apps/app/${test}\n`, status),
  ]
}
