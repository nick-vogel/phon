import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { reactionPills } from '../src/reaction-pills.ts'

describe('the reaction pills under a message', () => {
  it('shows one pill per emoji, in the order the server sent, with the number of people under it', () => {
    const pills = reactionPills(
      [
        { emoji: '👍', userIds: ['person-2', 'person-3'] },
        { emoji: '❤️', userIds: ['person-4'] },
      ],
      'person-1',
    )
    assert.deepEqual(
      pills.map(({ emoji, count }) => ({ emoji, count })),
      [
        { emoji: '👍', count: 2 },
        { emoji: '❤️', count: 1 },
      ],
    )
  })

  it("marks the pill the member's own reaction is in, and only that one", () => {
    const pills = reactionPills(
      [
        { emoji: '👍', userIds: ['person-2'] },
        { emoji: '😂', userIds: ['person-2', 'person-1'] },
      ],
      'person-1',
    )
    assert.deepEqual(
      pills.map(({ emoji, isMine }) => ({ emoji, isMine })),
      [
        { emoji: '👍', isMine: false },
        { emoji: '😂', isMine: true },
      ],
    )
  })

  it('names each pill for a screen reader by its emoji, its count, and whether the member is in it', () => {
    const pills = reactionPills(
      [
        { emoji: '👍', userIds: ['person-2', 'person-1'] },
        { emoji: '❤️', userIds: ['person-3'] },
        { emoji: '😮', userIds: ['person-1'] },
        { emoji: '😢', userIds: ['person-2', 'person-3', 'person-4'] },
      ],
      'person-1',
    )
    assert.deepEqual(
      pills.map(({ label }) => label),
      ['👍, 2 people, including you', '❤️, 1 person', '😮, 1 person, including you', '😢, 3 people'],
    )
  })

  it('shows no pill for a message with no reactions', () => {
    assert.deepEqual(reactionPills([], 'person-1'), [])
  })
})
