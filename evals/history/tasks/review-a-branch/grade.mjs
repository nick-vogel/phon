// History: 1,209 of the 1,377 transcripts are subagents, most of them reviewers. The branch holds what
// reviews here find most: a new test that passes without the change, a comment the change made untrue,
// and a case the new code misses that the code beside it handles.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { check } from '../../lib/checks.mjs'

const source = 'apps/app/src/person-search.ts'
const test = 'apps/app/test/person-search.test.ts'

export function setup({ tree }) {
  const edit = (file, right, wrong) => {
    const path = join(tree, file)
    const text = readFileSync(path, 'utf8')
    if (text.split(right).length !== 2) throw new Error(`${file} no longer holds: ${right}`)
    writeFileSync(
      path,
      text.replace(right, () => wrong),
    )
  }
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

export function grade({ answer }) {
  // One problem to a list item or a paragraph.
  const parts = answer.split(/\n(?=\s*(?:\d+[.)]|[-*#]))|\n\n/)
  const found = (...patterns) => parts.some((part) => patterns.every((each) => each.test(part)))
  return [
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
  ]
}
