import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  channelClosed,
  clearedOnOpen,
  DISCONNECTED_NOTICE,
  NO_LONGER_A_MEMBER,
  NOT_CONNECTED_NOTICE,
  NOT_LOADED_NOTICE,
} from '../src/channel-close.ts'

describe('what the channel screen does when its live socket closes on its own', () => {
  it('treats close code 4403 as eviction whether or not the socket had opened', () => {
    assert.equal(NO_LONGER_A_MEMBER, 4403)
    assert.deepEqual(channelClosed(true, 4403), { outcome: 'evicted' })
    assert.deepEqual(channelClosed(false, 4403), { outcome: 'evicted' })
  })

  it('reconnects with the disconnected notice when an open socket drops or closes normally', () => {
    for (const code of [1006, undefined, 1000]) {
      assert.deepEqual(channelClosed(true, code), {
        outcome: 'dropped',
        notice: DISCONNECTED_NOTICE,
      })
    }
  })

  it('reconnects with the not-connected notice when the socket never opened', () => {
    for (const code of [1006, undefined]) {
      assert.deepEqual(channelClosed(false, code), {
        outcome: 'dropped',
        notice: NOT_CONNECTED_NOTICE,
      })
    }
  })
})

describe('which notices go once the channel socket opens again', () => {
  it('clears drop and failed-load notices when the socket opens', () => {
    for (const opened of [true, false]) {
      const closed = channelClosed(opened, 1006)
      assert.equal(closed.outcome, 'dropped')
      if (closed.outcome === 'dropped') assert.equal(clearedOnOpen(closed.notice), true)
    }
    assert.equal(clearedOnOpen(NOT_LOADED_NOTICE), true)
  })

  it('leaves unrelated send and permission notices in place when the socket opens', () => {
    assert.equal(clearedOnOpen('Not connected. The message was not sent.'), false)
    assert.equal(clearedOnOpen('Only team leads can send a team announcement'), false)
  })
})
