import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Message } from '@phon/api-types'
import {
  notSent,
  type PendingSend,
  sendingAgain,
  settleByFrame,
  socketDropped,
} from '../src/pending-sends.ts'
import { message } from './fixtures.ts'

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

describe('a send whose socket dropped', () => {
  const SENDING: PendingSend = { ...SENT, state: 'sending' }
  const states = (sends: readonly PendingSend[]) => sends.map(({ state }) => state)

  it('is not sent, unless the check of a returning app was running', () => {
    assert.deepEqual(states(socketDropped([SENDING], false)), ['not-sent'])
    assert.deepEqual(states(socketDropped([SENDING], true)), ['sending'])
    assert.deepEqual(states(socketDropped([SENT], true)), ['not-sent'])
  })

  it('that keeps its wait keeps it through later drops, which fail the sends made since', () => {
    const kept = socketDropped([SENDING], true)
    const later: PendingSend = { ...SENDING, clientId: 'client-id-2' }

    const afterReconnectFailed = socketDropped([...kept, later], false)

    assert.deepEqual(states(afterReconnectFailed), ['sending', 'not-sent'])
    assert.deepEqual(states(notSent(afterReconnectFailed, SENT.clientId, 1)), [
      'not-sent',
      'not-sent',
    ])
  })

  it('and is sent again is not kept through the next drop', () => {
    const kept = socketDropped([SENDING], true)
    const again = sendingAgain(notSent(kept, SENT.clientId, 1), SENT.clientId)

    assert.deepEqual(states(socketDropped(again, false)), ['not-sent'])
  })
})

function stored(fields: Partial<Message>): Message {
  const pinned = { at: '2026-12-01T09:05:00.000Z', by: 'person-2' }
  return message({ authorId: 'person-1', body: SENT.body, pinned, ...fields })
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
