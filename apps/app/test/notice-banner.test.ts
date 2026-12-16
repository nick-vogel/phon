import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  DISCONNECTED_NOTICE,
  NOT_CONNECTED_NOTICE,
  NOT_LOADED_NOTICE,
} from '../src/channel-close.ts'
import { noticeBanner } from '../src/notice-banner.ts'

describe('how a notice reads as a banner', () => {
  it('draws nothing when there is no notice and no Reconnect', () => {
    assert.equal(noticeBanner({ notice: null, reconnect: false }), null)
  })

  it('classifies connection notices as connection tone and passes reconnect through', () => {
    for (const notice of [DISCONNECTED_NOTICE, NOT_CONNECTED_NOTICE, NOT_LOADED_NOTICE]) {
      assert.deepEqual(noticeBanner({ notice, reconnect: true }), {
        text: notice,
        tone: 'connection',
        reconnect: true,
      })
    }
    assert.deepEqual(noticeBanner({ notice: NOT_CONNECTED_NOTICE, reconnect: false }), {
      text: NOT_CONNECTED_NOTICE,
      tone: 'connection',
      reconnect: false,
    })
    assert.deepEqual(noticeBanner({ notice: null, reconnect: true }), {
      text: null,
      tone: 'connection',
      reconnect: true,
    })
  })

  it('classifies other notices as info tone regardless of reconnect state', () => {
    for (const reconnect of [false, true]) {
      assert.deepEqual(
        noticeBanner({ notice: 'Not connected. The message was not sent.', reconnect }),
        { text: 'Not connected. The message was not sent.', tone: 'info', reconnect },
      )
    }
  })
})
