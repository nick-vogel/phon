import type { ChannelHistory, ChannelList, ChannelPeople, Member, Message } from '@phon/api-types'
import { act, screen } from 'expo-router/testing-library'
import { saveSession } from '../../src/api/session'
import { markUrgentSetupSeen } from '../../src/urgent-setup'
import { installChannelSocket } from './channel-socket'
import { layOutChat } from './chat-layout'
import { answerServer } from './fakes'
import { startApp } from './start-app'

// A channel's connection that dies without closing (phon#95). What this test cannot observe, and
// the Simulator walk that covers it: see `startApp` and `chat-layout.ts`.

const MEMBER: Member = {
  personId: 'person-1',
  name: 'Ada Example',
  role: 'member',
  canCreate: [],
  canAssignRoles: false,
  canReadOversight: false,
  canMarkUrgent: false,
  canManageBirthdates: false,
  canModerate: false,
}
const CHANNELS: ChannelList = {
  channels: [{ id: 'channel-1', name: 'Welcome', kind: 'open', canPost: true }],
}
const PEOPLE: ChannelPeople = { people: [{ personId: 'person-2', name: 'Bea Example' }] }
const QUESTION: Message = {
  id: 'message-1',
  churchId: 'church-1',
  channelId: 'channel-1',
  authorId: 'person-2',
  body: 'Who is bringing the coffee?',
  sentAt: '2026-12-01T09:01:00.000Z',
  mentions: [],
  image: null,
  reactions: [],
}
const MISSED: Message = { ...QUESTION, id: 'message-2', body: 'Doors open at 8:30' }

function serverHolds(messages: Message[]) {
  const body: ChannelHistory = {
    messages,
    authors: [{ personId: 'person-2', name: 'Bea Example', avatar: null }],
  }
  answerServer('GET', '/channels/channel-1/messages', { status: 200, body })
}

async function openChannel() {
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  answerServer('GET', '/channels/channel-1/people', { status: 200, body: PEOPLE })
  serverHolds([QUESTION])
  await startApp({ initialUrl: '/channels/channel-1' })
  await screen.findByRole('button', { name: 'Send' })
  await layOutChat()
}

/** Passes time second by second, so the answer to each ping arrives before the next timer. */
async function pass(seconds: number) {
  for (let second = 0; second < seconds; second += 1) {
    await act(async () => {
      jest.advanceTimersByTime(1000)
    })
  }
  await layOutChat()
}

test('phon#95: a connection that dies without closing is opened again, and the message it missed shows', async () => {
  const socket = installChannelSocket()
  await openChannel()
  await pass(90)
  expect(socket.pings()).toBeGreaterThan(0)
  expect(socket.upgradeHeaders).toHaveLength(1)

  socket.goSilent()
  serverHolds([QUESTION, MISSED])
  // At most 20 seconds to the next ping, 15 for its answer and 1 before the reconnect.
  await pass(36)

  expect(socket.upgradeHeaders).toHaveLength(2)
  expect(await screen.findByText('Doors open at 8:30')).toBeOnTheScreen()
  expect(screen.queryByText('Disconnected from live messages')).toBeNull()
})
