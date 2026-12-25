import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { channelClosed, DISCONNECTED_NOTICE, NOT_CONNECTED_NOTICE } from '../src/channel-close.ts'

describe('what the channel screen does when its live socket closes on its own', () => {
  it('treats close code 4403 as eviction whether or not the socket had opened', () => {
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
