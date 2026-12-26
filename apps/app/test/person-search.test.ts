import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Person } from '@phon/api-types'
import { peopleMatching } from '../src/person-search.ts'

// phon#129: how the search over a private channel's people matches a name.
describe('the people a search matches', () => {
  const people: Person[] = [
    'Ana Álvarez',
    'Bo de la Cruz',
    "Cy O'Brien",
    'JOSÉ Ruiz',
    'Rosa Reed',
    'Søren Łuk',
  ].map((name) => ({ personId: name, name, role: 'member' }))
  const matching = (query: string) => peopleMatching(people, query).map((person) => person.name)

  it('hold the text in any part of the name, in the order of the list', () => {
    assert.deepEqual(matching('ros'), ['Rosa Reed'])
    assert.deepEqual(matching('cruz'), ['Bo de la Cruz'])
    assert.deepEqual(matching('ru'), ['Bo de la Cruz', 'JOSÉ Ruiz'])
    assert.deepEqual(matching('a al'), ['Ana Álvarez'])
    assert.deepEqual(matching('zed'), [])
  })

  it('match whatever the case and the accents, in the name or in the text', () => {
    assert.deepEqual(matching('jose'), ['JOSÉ Ruiz'])
    assert.deepEqual(matching('ALVAREZ'), ['Ana Álvarez'])
    assert.deepEqual(matching('rósa'), ['Rosa Reed'])
    // One letter each, so taking the accents off leaves them as they are.
    assert.deepEqual(matching('soren luk'), ['Søren Łuk'])
  })

  it('match the curly apostrophe the iOS keyboard types', () => {
    assert.deepEqual(matching('o’brien'), ["Cy O'Brien"])
  })

  it('are everyone while the text is empty or only spaces, and spaces around it do not count', () => {
    assert.equal(matching('').length, people.length)
    assert.equal(matching('  ').length, people.length)
    assert.deepEqual(matching(' bo  de '), ['Bo de la Cruz'])
  })
})
