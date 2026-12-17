import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { ChannelSummary, Member } from '@phon/api-types'
import { channelListView, mayCompose } from '../src/channel-list.ts'

/** The clock every preview reads: noon on Wednesday 25 November 2026, a 24 hour clock. */
const AT = { now: new Date(2026, 10, 25, 12, 0), uses24hourClock: true }

describe('the channel list while it loads or fails', () => {
  it('shows loading while the channels load', () => {
    assert.deepEqual(channelListView({ state: 'loading' }, null, AT), { kind: 'loading' })
  })

  it('shows the failure message unchanged', () => {
    const message = 'Channels could not be loaded. Pull down to try again.'
    assert.deepEqual(channelListView({ state: 'failed', message }, null, AT), {
      kind: 'failed',
      message,
    })
  })
})

/** A member with no permissions; each test turns on what it needs. */
function member(overrides: Partial<Member> = {}): Member {
  return {
    personId: 'p1',
    name: 'Sam Rivera',
    role: 'member',
    canCreate: [],
    canAssignRoles: false,
    canReadOversight: false,
    canMarkUrgent: false,
    canManageBirthdates: false,
    canModerate: false,
    ...overrides,
  }
}

describe('the channel list with no channels', () => {
  const empty = { state: 'loaded', channels: [] } as const

  it('shows an empty state and includes the New channel guidance only for members who can create channels', () => {
    const beforeLoad = channelListView(empty, null, AT)
    const cannotCreate = channelListView(empty, member({ canCreate: [] }), AT)
    const canCreate = channelListView(empty, member({ canCreate: ['open'] }), AT)

    assert.equal(beforeLoad.kind, 'empty')
    assert.equal(cannotCreate.kind, 'empty')
    assert.equal(canCreate.kind, 'empty')
    if (
      beforeLoad.kind === 'empty' &&
      cannotCreate.kind === 'empty' &&
      canCreate.kind === 'empty'
    ) {
      assert.equal(cannotCreate.body, beforeLoad.body)
      assert.ok(canCreate.body.length > cannotCreate.body.length)
      assert.match(canCreate.body, /New channel/)
      assert.doesNotMatch(cannotCreate.body, /New channel/)
    }
  })
})

function channel(id: string, name: string, extra: Partial<ChannelSummary> = {}): ChannelSummary {
  return { id, name, kind: 'open', canPost: true, ...extra }
}

/** Each section as its key, its title and the names of its channels, in order. */
function outline(view: ReturnType<typeof channelListView>) {
  assert.equal(view.kind, 'channels')
  if (view.kind !== 'channels') return []
  return view.sections.map((section) => ({
    key: section.key,
    title: section.title,
    names: section.rows.map((row) => row.channel.name),
  }))
}

describe('the channel list sections', () => {
  it("keeps the member's own channels in the server's order, under no heading", () => {
    const channels = [
      channel('c1', 'Worship'),
      channel('c2', 'Announcements'),
      channel('c3', 'Kids'),
    ]
    assert.deepEqual(outline(channelListView({ state: 'loaded', channels }, null, AT)), [
      { key: 'own', title: null, names: ['Worship', 'Announcements', 'Kids'] },
    ])
  })

  it('puts oversight channels under their own heading after the own ones, each in server order', () => {
    const channels = [
      channel('c1', 'Youth', { oversight: true }),
      channel('c2', 'Worship'),
      channel('c3', 'Elders', { oversight: true }),
      channel('c4', 'Band'),
    ]
    assert.deepEqual(outline(channelListView({ state: 'loaded', channels }, null, AT)), [
      { key: 'own', title: null, names: ['Worship', 'Band'] },
      { key: 'oversight', title: 'Oversight', names: ['Youth', 'Elders'] },
    ])
  })

  it('shows only the oversight section when every channel is overseen', () => {
    const channels = [
      channel('c1', 'Youth', { oversight: true }),
      channel('c2', 'Elders', { oversight: true }),
    ]
    assert.deepEqual(outline(channelListView({ state: 'loaded', channels }, null, AT)), [
      { key: 'oversight', title: 'Oversight', names: ['Youth', 'Elders'] },
    ])
  })
})

/** The one row a list of one channel draws. */
function onlyRow(summary: ChannelSummary) {
  const view = channelListView({ state: 'loaded', channels: [summary] }, null, AT)
  assert.equal(view.kind, 'channels')
  if (view.kind !== 'channels') throw new Error('no rows')
  const row = view.sections[0]?.rows[0]
  if (row === undefined) throw new Error('no rows')
  return row
}

describe('a channel row', () => {
  const spoken: [ChannelSummary['kind'], string][] = [
    ['announcements', 'Sunday, announcements channel'],
    ['open', 'Sunday, open channel'],
    ['private', 'Sunday, private channel'],
    ['small-group', 'Sunday, small group'],
    ['team', 'Sunday, team channel'],
    ['team-leads', 'Sunday, team leads channel'],
  ]
  for (const [kind, label] of spoken) {
    it(`reads a ${kind} channel's name and then its kind`, () => {
      assert.equal(onlyRow(channel('c1', 'Sunday', { kind })).accessibilityLabel, label)
    })
  }

  it('marks a team channel only when the member leads it', () => {
    const leading = onlyRow(channel('c1', 'Band', { kind: 'team', leads: true }))
    const plain = onlyRow(channel('c1', 'Band', { kind: 'team' }))
    assert.equal(leading.leads, true)
    assert.match(leading.accessibilityLabel, /lead/i)
    assert.equal(plain.leads, false)
    assert.doesNotMatch(plain.accessibilityLabel, /lead/i)
  })
})

describe("a channel row's unread state", () => {
  it('marks a channel with an unread message as unread', () => {
    assert.equal(onlyRow(channel('c1', 'Band', { unread: true })).unread, true)
  })

  it('does not mark a channel the member has read', () => {
    assert.equal(onlyRow(channel('c1', 'Band', { unread: false })).unread, false)
  })

  it('shows the count of unread mentions as the badge', () => {
    assert.equal(onlyRow(channel('c1', 'Band', { unread: true, mentions: 2 })).mentions, '2')
    assert.equal(onlyRow(channel('c1', 'Band', { unread: true, mentions: 99 })).mentions, '99')
  })

  it('shows no badge when no unread message mentions the member', () => {
    assert.equal(onlyRow(channel('c1', 'Band', { unread: true, mentions: 0 })).mentions, null)
    assert.equal(onlyRow(channel('c1', 'Band', { unread: true })).mentions, null)
  })

  it('caps the badge at 99+', () => {
    assert.equal(onlyRow(channel('c1', 'Band', { unread: true, mentions: 120 })).mentions, '99+')
  })

  it('mutes a channel with alerts off and keeps its unread state and badge', () => {
    const row = onlyRow(channel('c1', 'Band', { unread: true, mentions: 3, alertLevel: 'off' }))
    assert.equal(row.muted, true)
    assert.equal(row.unread, true)
    assert.equal(row.mentions, '3')
  })

  it('does not mute a channel with any other alert level', () => {
    for (const alertLevel of [
      'every-message',
      'mentions-and-team-announcements',
      'mentions',
    ] as const) {
      assert.equal(onlyRow(channel('c1', 'Band', { alertLevel })).muted, false)
    }
  })
})

describe("a channel row's preview", () => {
  const lastMessage = {
    authorFirstName: 'Ana',
    body: 'See you Sunday',
    image: null,
    sentAt: new Date(2026, 10, 25, 9, 5).toISOString(),
  }

  it('previews the last message and its time, read on the clock it is given', () => {
    assert.deepEqual(onlyRow(channel('c1', 'Band', { lastMessage })).preview, {
      text: 'Ana: See you Sunday',
      time: '09:05',
    })
  })

  it('shows no preview for a channel with no messages yet', () => {
    assert.equal(onlyRow(channel('c1', 'Band', { lastMessage: null })).preview, null)
  })

  it('speaks unread state even with zero mentions', () => {
    const unreadOnly = onlyRow(channel('c1', 'Band', { unread: true, mentions: 0 }))
    const read = onlyRow(channel('c1', 'Band', { unread: false, mentions: 0 }))
    assert.match(unreadOnly.accessibilityLabel, /\bunread\b/)
    assert.doesNotMatch(unreadOnly.accessibilityLabel, /mention/)
    assert.doesNotMatch(read.accessibilityLabel, /\bunread\b/)
  })

  it('includes mention count (singular/plural), alerts off, lead state, and preview in accessibility label', () => {
    const plural = onlyRow(
      channel('c1', 'Band', {
        kind: 'team',
        leads: true,
        unread: true,
        mentions: 2,
        alertLevel: 'off',
        lastMessage,
      }),
    )
    assert.match(plural.accessibilityLabel, /\bunread\b,/)
    assert.match(plural.accessibilityLabel, /2 unread mentions/)
    assert.match(plural.accessibilityLabel, /alerts off/)
    assert.match(plural.accessibilityLabel, /lead/i)
    assert.match(plural.accessibilityLabel, /Ana: See you Sunday/)
    assert.match(plural.accessibilityLabel, /09:05/)

    const singular = onlyRow(channel('c1', 'Band', { unread: true, mentions: 1 }))
    assert.match(singular.accessibilityLabel, /\bunread\b,/)
    assert.match(singular.accessibilityLabel, /1 unread mention(?!s)/)
  })
})

describe('an oversight channel row', () => {
  it('shows only its name, even when the summary carries the member fields', () => {
    const row = onlyRow(
      channel('c1', 'Youth', {
        kind: 'private',
        oversight: true,
        unread: true,
        mentions: 4,
        alertLevel: 'off',
        lastMessage: {
          authorFirstName: 'Ana',
          body: 'Hi',
          image: null,
          sentAt: new Date(2026, 10, 25, 9, 5).toISOString(),
        },
      }),
    )
    assert.equal(row.unread, false)
    assert.equal(row.muted, false)
    assert.equal(row.mentions, null)
    assert.equal(row.preview, null)
    assert.equal(row.accessibilityLabel, 'Youth, private channel')
  })
})

describe('whether the header offers New channel', () => {
  it('does not before the member has loaded', () => {
    assert.equal(mayCompose(null), false)
  })

  it('does not for a member who may create no kind of channel', () => {
    assert.equal(mayCompose(member({ canCreate: [] })), false)
  })

  it('does for a member who may create a channel', () => {
    assert.equal(mayCompose(member({ canCreate: ['open'] })), true)
  })
})
