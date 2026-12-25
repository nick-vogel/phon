import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Member } from '@phon/api-types'
import { reactionPills, reactorNames } from '../src/reaction-pills.ts'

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

  it('says Not sent on the pill of a reaction that was not sent, with no count when nobody is under it', () => {
    const pills = reactionPills(
      [
        { emoji: '👍', userIds: ['person-2', 'person-1'] },
        { emoji: '❤️', userIds: [] },
        { emoji: '😮', userIds: ['person-2'] },
      ],
      'person-1',
      ['👍', '❤️'],
    )
    assert.deepEqual(
      pills.map(({ text, label }) => [text, label]),
      [
        ['2 · Not sent', '👍, 2 people, including you, Not sent'],
        ['Not sent', '❤️, Not sent'],
        ['1', '😮, 1 person'],
      ],
    )
  })

  it('shows no pill for a message with no reactions', () => {
    assert.deepEqual(reactionPills([], 'person-1'), [])
  })
})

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

describe('who reacted to a message', () => {
  // The channel's names: the people list's Bea, and Dee, whom only the history authors name.
  const NAMES = new Map([
    ['person-2', 'Bea Example'],
    ['person-3', 'Dee Example'],
  ])

  it('lists one section per emoji, in the order the server sent, each person by name in the order they reacted', () => {
    const sections = reactorNames(
      [
        { emoji: '👍', personIds: ['person-3', 'person-1', 'person-2'] },
        { emoji: '❤️', personIds: ['person-2'] },
      ],
      ME,
      NAMES,
    )
    assert.deepEqual(
      sections.map(({ emoji, names }) => ({ emoji, names })),
      [
        { emoji: '👍', names: ['Dee Example', 'Ada Example', 'Bea Example'] },
        { emoji: '❤️', names: ['Bea Example'] },
      ],
    )
  })

  it("lists the member by their own name from /me, whatever the channel's names say", () => {
    const sections = reactorNames(
      [{ emoji: '😂', personIds: ['person-1'] }],
      ME,
      new Map([['person-1', 'Someone Else']]),
    )
    assert.deepEqual(sections[0]?.names, ['Ada Example'])
  })

  it('lists a person neither the people list nor the history names as "Former member"', () => {
    const sections = reactorNames([{ emoji: '❤️', personIds: ['person-9', 'person-2'] }], ME, NAMES)
    assert.deepEqual(sections[0]?.names, ['Former member', 'Bea Example'])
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

  it('heads each section for a screen reader with its emoji and how many people used it', () => {
    const sections = reactorNames(
      [
        { emoji: '👍', personIds: ['person-2', 'person-1'] },
        { emoji: '❤️', personIds: ['person-9'] },
      ],
      ME,
      NAMES,
    )
    assert.deepEqual(
      sections.map(({ heading }) => heading),
      ['👍, 2 people', '❤️, 1 person'],
    )
  })

  it('lists nothing for a message with no reactions', () => {
    assert.deepEqual(reactorNames([], ME, NAMES), [])
  })
})
