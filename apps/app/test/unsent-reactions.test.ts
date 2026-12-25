import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Member, Message, Reaction } from '@phon/api-types'
import { toChatMessages } from '../src/channel-messages.ts'
import {
  type ReactionTry,
  reactionRefused,
  reactionsLost,
  settleReactions,
  tried,
  withUnsentReactions,
} from '../src/unsent-reactions.ts'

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

function message(reactions: Reaction[]): Message {
  return {
    id: 'message-1',
    churchId: 'church-1',
    channelId: 'channel-1',
    authorId: 'person-2',
    body: 'Who is bringing the coffee?',
    sentAt: '2026-12-01T09:01:00.000Z',
    mentions: [],
    image: null,
    reactions,
  }
}

function reaction(fields: Partial<ReactionTry> = {}): ReactionTry {
  return { messageId: 'message-1', emoji: '👍', wanted: true, state: 'not-sent', ...fields }
}

const states = (tries: readonly ReactionTry[]) => tries.map(({ emoji, state }) => [emoji, state])

describe("the member's reactions that were not sent", () => {
  it('keeps one try per message and emoji, the latest', () => {
    const heart = reaction({ emoji: '❤️' })
    const again = reaction({ state: 'sending' })
    assert.deepEqual(tried([reaction(), heart], again), [heart, again])
  })

  it('marks every reaction still waiting as not sent when the socket drops', () => {
    const waiting = [reaction({ state: 'sending' }), reaction({ emoji: '❤️', state: 'sending' })]
    assert.deepEqual(states(reactionsLost(waiting)), [
      ['👍', 'not-sent'],
      ['❤️', 'not-sent'],
    ])
  })

  it('marks only the oldest reaction still waiting as not sent when the server refuses one', () => {
    const waiting = [
      reaction({ emoji: '🙏' }),
      reaction({ state: 'sending' }),
      reaction({ emoji: '❤️', state: 'sending' }),
    ]
    assert.deepEqual(states(reactionRefused(waiting)), [
      ['🙏', 'not-sent'],
      ['👍', 'not-sent'],
      ['❤️', 'sending'],
    ])
  })

  // phon#25: the server refuses a try on a deleted message too, so its pill could only fail again.
  it('shows no pill for one on a message marked as deleted', () => {
    const gone = { at: '2026-12-01T09:05:00.000Z', by: 'person-2' }
    const rows = toChatMessages([{ ...message([]), deleted: gone }], ME)
    const [shown] = withUnsentReactions(rows, [reaction()], ME.personId)
    assert.deepEqual(shown?.reactions, [])
  })

  it("settles a reaction once the server's set agrees with it, whichever way it went", () => {
    const mine = [message([{ emoji: '👍', personIds: ['person-1'] }])]
    const none = [message([])]
    assert.deepEqual(settleReactions([reaction()], mine, 'person-1'), [])
    assert.deepEqual(settleReactions([reaction()], none, 'person-1'), [reaction()])
    const takenOff = reaction({ wanted: false })
    assert.deepEqual(settleReactions([takenOff], none, 'person-1'), [])
    assert.deepEqual(settleReactions([takenOff], mine, 'person-1'), [takenOff])
  })

  it('settles nothing for a message the screen does not hold', () => {
    assert.deepEqual(settleReactions([reaction()], [], 'person-1'), [reaction()])
  })

  it('adds a pill nobody is under for an unsent emoji, and marks one already there', () => {
    const rows = toChatMessages([message([{ emoji: '❤️', personIds: ['person-2'] }])], ME)
    const [row] = withUnsentReactions(rows, [reaction(), reaction({ emoji: '❤️' })], 'person-1')
    assert.deepEqual(row?.reactions, [
      { emoji: '❤️', userIds: ['person-2'] },
      { emoji: '👍', userIds: [] },
    ])
    assert.deepEqual(row?.unsentReactions, ['👍', '❤️'])
  })

  it('marks nothing while a reaction is on its way, or once the row already shows it', () => {
    const rows = toChatMessages([message([{ emoji: '👍', personIds: ['person-1'] }])], ME)
    assert.deepEqual(withUnsentReactions(rows, [reaction()], 'person-1'), rows)
    const waiting = reaction({ emoji: '❤️', state: 'sending' })
    assert.deepEqual(withUnsentReactions(rows, [waiting], 'person-1'), rows)
  })
})
