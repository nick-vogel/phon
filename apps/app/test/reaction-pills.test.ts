import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Member } from '@phon/api-types'
import { reactionPills, reactorNames } from '../src/reaction-pills.ts'

// End-to-end pill rendering, selection, accessibility labels, and reactor sheet flows are covered
// by `test/router/channel-reactions.test.tsx`. These unit tests pin edge cases not exercised there.

const ME: Member = {
  personId: 'person-1',
  name: 'Ada Example',
  role: 'member',
  canCreate: [],
  canAssignRoles: false,
  canReadOversight: false,
  canMarkUrgent: false,
  canManageBirthdates: false,
  canModerate: false,
}

describe('reaction pill and reactor-name rules', () => {
  it('preserves server emoji order and reactor order', () => {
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

    const names = new Map([
      ['person-2', 'Bea Example'],
      ['person-3', 'Dee Example'],
    ])
    const sections = reactorNames(
      [
        { emoji: '👍', personIds: ['person-3', 'person-1', 'person-2'] },
        { emoji: '❤️', personIds: ['person-2'] },
      ],
      ME,
      names,
    )
    assert.deepEqual(
      sections.map(({ emoji, names: list }) => ({ emoji, names: list })),
      [
        { emoji: '👍', names: ['Dee Example', 'Ada Example', 'Bea Example'] },
        { emoji: '❤️', names: ['Bea Example'] },
      ],
    )
  })

  it('returns empty arrays for a message with no reactions', () => {
    assert.deepEqual(reactionPills([], 'person-1'), [])
    assert.deepEqual(reactorNames([], ME, new Map()), [])
  })

  it("lists the member by their own name from /me, whatever the channel's names say", () => {
    const sections = reactorNames(
      [{ emoji: '😂', personIds: ['person-1'] }],
      ME,
      new Map([['person-1', 'Someone Else']]),
    )
    assert.deepEqual(sections[0]?.names, ['Ada Example'])
  })

  it('lists only the member before the people list loads, calling nobody a former member', () => {
    const sections = reactorNames(
      [
        { emoji: '👍', personIds: ['person-2', 'person-1'] },
        { emoji: '❤️', personIds: ['person-9'] },
      ],
      ME,
      null,
    )
    assert.deepEqual(
      sections.map(({ emoji, names }) => ({ emoji, names })),
      [
        { emoji: '👍', names: ['Ada Example'] },
        { emoji: '❤️', names: [] },
      ],
    )
  })
})
