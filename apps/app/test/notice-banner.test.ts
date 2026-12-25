import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  DISCONNECTED_NOTICE,
  NOT_CONNECTED_NOTICE,
  NOT_LOADED_NOTICE,
} from '../src/channel-close.ts'
import {
  type ChannelFacts,
  connectionNotice,
  noticeBanners,
  OPENING_FACTS,
} from '../src/notice-banner.ts'
import type { PendingSend } from '../src/pending-sends.ts'

const SHOWING: ChannelFacts = { ...OPENING_FACTS, historyLoaded: true }

describe('what the connection and the reads have to say', () => {
  it('says nothing while the channel opens, and once it is showing and connected', () => {
    assert.equal(connectionNotice(OPENING_FACTS), null)
    assert.equal(connectionNotice(SHOWING), null)
  })

  it('says a channel that is showing is disconnected through a drop, even with a read failing', () => {
    for (const dropped of [DISCONNECTED_NOTICE, NOT_CONNECTED_NOTICE]) {
      assert.equal(connectionNotice({ ...SHOWING, dropped }), dropped)
      assert.equal(connectionNotice({ ...SHOWING, dropped, historyFailing: true }), dropped)
    }
  })

  it('says a channel could not be loaded when it is not showing, connected or not', () => {
    for (const dropped of [null, NOT_CONNECTED_NOTICE]) {
      const unread = { ...OPENING_FACTS, dropped, historyFailing: true }
      assert.equal(connectionNotice(unread), NOT_LOADED_NOTICE)
      const noMember = { ...SHOWING, dropped, memberFailing: true }
      assert.equal(connectionNotice(noMember), NOT_LOADED_NOTICE)
    }
  })

  it('says a channel that is showing could not be loaded when its read fails while connected', () => {
    assert.equal(connectionNotice({ ...SHOWING, historyFailing: true }), NOT_LOADED_NOTICE)
  })
})

function send(state: PendingSend['state']): PendingSend {
  return {
    clientId: 'client-1',
    body: 'Doors open at 8:30',
    mentions: [],
    teamAnnouncement: false,
    urgent: false,
    sentAt: 0,
    state,
    attempt: 1,
  }
}

describe('the banners the channel screen draws', () => {
  it('puts another notice under the connection one, which keeps Reconnect', () => {
    const facts = { ...SHOWING, historyFailing: true }
    assert.deepEqual(noticeBanners(facts, { text: 'Refused' }, []), [
      { text: NOT_LOADED_NOTICE, tone: 'connection', reconnect: true },
      { text: 'Refused', tone: 'info', reconnect: false },
    ])
  })

  it("puts a send refused for want of a connection in the drop notice's place, with Reconnect", () => {
    const facts = { ...SHOWING, dropped: DISCONNECTED_NOTICE }
    assert.deepEqual(noticeBanners(facts, { text: 'Refused', offline: true }, []), [
      { text: 'Refused', tone: 'info', reconnect: true },
    ])
  })

  it('keeps "could not be loaded" beside a send refused for want of a connection', () => {
    const facts = { ...OPENING_FACTS, historyFailing: true }
    assert.deepEqual(
      noticeBanners(facts, { text: 'Refused', offline: true }, []).map(({ text }) => text),
      [NOT_LOADED_NOTICE, 'Refused'],
    )
  })

  it('shows a notice about a send only while that send is shown as not sent', () => {
    const notice = { text: 'Refused', clientId: 'client-1' }
    assert.deepEqual(noticeBanners(SHOWING, notice, [send('not-sent')]), [
      { text: 'Refused', tone: 'info', reconnect: false },
    ])
    assert.deepEqual(noticeBanners(SHOWING, notice, [send('sending')]), [])
    assert.deepEqual(noticeBanners(SHOWING, notice, []), [])
  })
})
