import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { pushMessages } from '../../server/src/expo-push.ts'
import { MESSAGES_CHANNEL, URGENT_CHANNEL } from '../src/notification-channels.ts'
import { message } from './fixtures.ts'

const context = { channelName: 'general', authorName: 'Ana' }

describe('the Android channels a push names', () => {
  it('sends a Time Sensitive push to the urgent channel the app declares', () => {
    const [push] = pushMessages(message({ urgent: true }), context, [
      { token: 'ExponentPushToken[a]', interruptionLevel: 'time-sensitive' },
    ])
    assert.equal(push?.channelId, URGENT_CHANNEL)
    assert.equal(URGENT_CHANNEL, 'urgent')
  })

  it('sends an ordinary push to the messages channel the app declares', () => {
    const [push] = pushMessages(message(), context, [
      { token: 'ExponentPushToken[b]', interruptionLevel: 'active' },
    ])
    assert.equal(push?.channelId, MESSAGES_CHANNEL)
    assert.equal(MESSAGES_CHANNEL, 'messages')
  })
})
