import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { notSent, type PendingSend, sendingAgain } from '../src/pending-sends.ts'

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
