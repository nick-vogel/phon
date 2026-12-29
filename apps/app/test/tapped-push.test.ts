import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { pushDestination, pushSubject } from '../src/tapped-push.ts'
import { member } from './fixtures.ts'

const CHANNEL = { id: 'channel-1', name: 'Welcome', kind: 'open' as const, canPost: false }

describe('what a tapped push is about', () => {
  it('is nothing for data that is missing or not understood', () => {
    for (const data of [
      undefined,
      null,
      'channel-1',
      [],
      {},
      { channelId: 'channel-1' },
      { channelId: 1, messageId: 2 },
      { birthdateRequestFor: null },
      // From a newer server: its type says it is not a plain message push.
      { type: 'poll', channelId: 'channel-1', messageId: 'message-1' },
    ]) {
      assert.equal(pushSubject(data), null, JSON.stringify(data))
    }
  })
})

describe('where a tapped push leads', () => {
  const lead = (data: unknown, me = member()) => {
    const subject = pushSubject(data)
    assert.ok(subject !== null)
    return pushDestination(subject, me, [CHANNEL])
  }

  it("opens a message's channel as the channel list would, at the message", () => {
    assert.deepEqual(lead({ channelId: 'channel-1', messageId: 'message-1' }), {
      pathname: '/channels/[channelId]',
      params: {
        channelId: 'channel-1',
        name: 'Welcome',
        canPost: 'false',
        oversight: 'false',
        leads: 'false',
        messageId: 'message-1',
      },
    })
  })

  it('goes to the channel list for a channel the person does not have', () => {
    assert.equal(lead({ channelId: 'channel-9', messageId: 'message-1' }), '/')
  })

  it('opens each admin screen only for someone the server lets use it', () => {
    // The reported message's channel is in the data too, and the report is still what it is about.
    const report = { type: 'report', reportId: 'r1', channelId: 'channel-1', messageId: 'm1' }
    const birthdate = { birthdateRequestFor: 'person-2' }
    const admin = { type: 'new-admin', personId: 'person-3' }

    assert.equal(lead(report, member({ canModerate: true })), '/reports')
    assert.equal(lead(birthdate, member({ canManageBirthdates: true })), '/birthdate-requests')
    assert.equal(lead(admin, member({ canAssignRoles: true })), '/roles')
    for (const data of [report, birthdate, admin]) assert.equal(lead(data), '/')
  })
})
