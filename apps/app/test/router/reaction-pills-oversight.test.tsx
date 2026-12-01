import type { ChannelHistory, ChannelList, ChannelPeople, Member } from '@phon/api-types'
import { fireEvent, screen } from 'expo-router/testing-library'
import { installChannelSocket } from './channel-socket'
import { layOutChat } from './chat-layout'
import { answerServer, storeSession } from './fakes'
import { startApp } from './start-app'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`. Nor can
// it measure layout, so how the pills look under oversight, where the row sits beside its bubble
// and how it wraps at the largest accessibility text size are for the Simulator walk, as is
// VoiceOver and TalkBack reading each pill as dimmed. It sees each pill as the accessibility tree
// reports it to them, and the frames the screen sends.

// An admin, reading a private channel they are not in, by oversight.
const ADMIN: Member = {
  personId: 'person-9',
  name: 'Ida Admin',
  role: 'admin',
  canCreate: [],
  canAssignRoles: true,
  canReadOversight: true,
  canMarkUrgent: true,
  canManageBirthdates: false,
  canModerate: true,
}

const CHANNELS: ChannelList = {
  channels: [{ id: 'channel-1', name: 'Elders', kind: 'private', canPost: false, oversight: true }],
}

const HISTORY: ChannelHistory = {
  messages: [
    {
      id: 'message-1',
      churchId: 'church-1',
      channelId: 'channel-1',
      authorId: 'person-2',
      body: 'Meeting moved to Thursday',
      sentAt: '2026-12-01T09:01:00.000Z',
      mentions: [],
      image: null,
      reactions: [
        { emoji: '👍', personIds: ['person-2', 'person-3'] },
        { emoji: '🙏', personIds: ['person-3'] },
      ],
    },
  ],
  authors: [{ personId: 'person-2', name: 'Bea Example', avatar: null }],
}

const PEOPLE: ChannelPeople = { people: [{ personId: 'person-2', name: 'Bea Example' }] }

// phon#14: under oversight the pills show, and a tap on one reacts with nothing.
test('an admin reading by oversight sees the pills, and a tap on one sends nothing', async () => {
  const socket = installChannelSocket()
  storeSession('test-session')
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: ADMIN })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  answerServer('GET', '/channels/channel-1/messages', { status: 200, body: HISTORY })
  answerServer('GET', '/channels/channel-1/people', { status: 200, body: PEOPLE })
  await startApp({ initialUrl: '/' })
  await fireEvent.press(await screen.findByRole('button', { name: 'Done' }))
  await fireEvent.press(await screen.findByText('Elders'))
  // The history loads once the socket opens, and the rows draw once the chat is laid out.
  await screen.findByText(/You read this channel as an admin/)
  await layOutChat()
  expect(screen.getByText('Meeting moved to Thursday')).toBeTruthy()

  const thumbs = screen.getByRole('button', { name: '👍, 2 people' })
  const pray = screen.getByRole('button', { name: '🙏, 1 person' })
  for (const pill of [thumbs, pray]) {
    expect(pill).toBeDisabled()
    await fireEvent.press(pill)
  }

  expect(socket.sent).toEqual([])
})
