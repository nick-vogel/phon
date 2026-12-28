import type { Member, Message } from '@phon/api-types'

/** The signed-in member, with no permissions; each test turns on what it needs. */
export function member(overrides: Partial<Member> = {}): Member {
  return {
    personId: 'person-1',
    name: 'Ada Example',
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

/** A text message from someone else. `report-rows.test.ts` reads this body. */
export function message(overrides: Partial<Message> = {}): Message {
  return {
    id: 'message-1',
    churchId: 'church-1',
    channelId: 'channel-1',
    authorId: 'person-2',
    body: 'See you Sunday',
    sentAt: '2026-12-01T09:00:00.000Z',
    mentions: [],
    image: null,
    reactions: [],
    ...overrides,
  }
}
