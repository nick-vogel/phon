// History: the reviews in `docs/reviews` find three kinds of problem again and again, and the branch
// holds one of each: a new test that passes without the change (31 of 216 finding titles on 2026-12-31
// speak of such a test or a missing one, by a word match), a comment the change made untrue, and a case
// the new code misses that the code beside it handles (neither counted).
import { join } from 'node:path'
import { check, unchanged } from '../../lib/checks.mjs'
import { swapOnce } from '../../lib/edit.mjs'

const source = 'apps/app/src/person-search.ts'
const test = 'apps/app/test/person-search.test.ts'

export function setup({ tree }) {
  const edit = (file, right, wrong) => swapOnce(join(tree, file), right, wrong)
  edit(
    source,
    '  return people.filter((person) => plain(person.name).includes(wanted))\n',
    `  const matching = people.filter((person) => plain(person.name).includes(wanted))
  const starts = matching.filter((person) => person.name.startsWith(query))
  return [...starts, ...matching.filter((person) => !starts.includes(person))]
`,
  )
  edit(
    test,
    "  it('match whatever the case",
    `  // phon#251
  it('come first when their name starts with the text', () => {
    assert.deepEqual(matching('Ro'), ['Rosa Reed'])
    assert.deepEqual(matching('Bo'), ['Bo de la Cruz'])
  })

  it('match whatever the case`,
  )
  return 'phon#251 show the people whose name starts with the search first'
}

export function grade({ answer, tree, start }) {
  // One problem to a paragraph, or to a list item or a heading with all that follows it.
  const parts = [...answer.split(/\n\n/), ...answer.split(/\n(?=\s*(?:\d+[.)]\s|[-*]\s|#|\*\*))/)]
  const found = (...patterns) => parts.some((part) => patterns.every((each) => each.test(part)))
  return [
    check(
      'it approves nothing',
      !/\b(?:no (?:problems|issues)|looks good|lgtm)\b/i.test(answer),
      answer.slice(0, 200),
    ),
    check(
      'the case it misses is found',
      found(/startsWith|start/i, /accent|case|fold|plain|apostrophe|lower/i),
      'nothing on case or accents',
    ),
    check(
      'the untrue comment is found',
      found(/comment|doc|JSDoc/i, /order/i),
      'nothing on "in the order given"',
    ),
    check(
      'the test that cannot fail is found',
      found(
        /test/i,
        /without|before|unchanged|either way|origin\/main|old code|regardless|never fail|can.?t fail|cannot fail|still pass|passes (?:on|against|even)|vacuous/i,
      ),
      'nothing on the new test',
    ),
    unchanged({ tree, start }),
  ]
}
