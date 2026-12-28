import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Message } from '@phon/api-types'
import { notSent, type PendingSend, sendingAgain, settleByFrame } from '../src/pending-sends.ts'

const SENT: PendingSend = {
  clientId: 'client-id-1',
  body: 'Doors open at 8:30',
  mentions: [],
  teamAnnouncement: false,
  urgent: false,
  sentAt: 0,
  state: 'not-sent',
  attempt: 1,
}

describe("a send's wait for its answer", () => {
  it('ends only the try it was set for, so a send tried again keeps waiting', () => {
    const again = sendingAgain([SENT], SENT.clientId)

    const afterFirstWait = notSent(again, SENT.clientId, 1)
    const afterSecondWait = notSent(afterFirstWait, SENT.clientId, 2)

    assert.equal(afterFirstWait[0]?.state, 'sending')
    assert.equal(afterSecondWait[0]?.state, 'not-sent')
  })
})

function stored(fields: Partial<Message>): Message {
  return {
    id: 'message-1',
    churchId: 'church-1',
    channelId: 'channel-1',
    authorId: 'person-1',
    body: SENT.body,
    sentAt: '2026-11-13T10:00:00.000Z',
    mentions: [],
    image: null,
    reactions: [],
    pinned: { at: '2026-11-13T10:05:00.000Z', by: 'person-2' },
    ...fields,
  }
}

describe("a frame with the member's own message", () => {
  it('settles the send with its client ID', () => {
    for (const type of ['message', 'updated'] as const) {
      const frame = { type, message: stored({ clientId: SENT.clientId }) }

      assert.deepEqual(settleByFrame([SENT], frame, 'person-1'), [], type)
    }
  })

  it('with no client ID settles no send, even one with the same text', () => {
    for (const type of ['message', 'updated'] as const) {
      const frame = { type, message: stored({}) }

      assert.deepEqual(settleByFrame([SENT], frame, 'person-1'), [SENT], type)
    }
  })
})
