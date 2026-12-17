import type { ChannelHistory, ChannelList, ChannelPeople, Member } from '@phon/api-types'
import { fireEvent, screen } from 'expo-router/testing-library'
import { saveSession } from '../../src/api/session'
import { markUrgentSetupSeen } from '../../src/urgent-setup'
import { installChannelSocket } from './channel-socket'
import { answerServer } from './fakes'
import { startApp } from './start-app'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`. The refused
// upgrade's reason is SocketRocket's on iOS (`src/update-required.ts` names both platforms'); the
// Simulator demo of phon#46 shows the real one against a local Worker that refuses the app. Kept in
// its own file so `update-required.ts` keeps its production one-way latch with no reset hook.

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

const HISTORY: ChannelHistory = { messages: [], authors: [] }
const PEOPLE: ChannelPeople = { people: [] }

test('a 426 refusing the channel socket shows the update screen in place of the channel', async () => {
  const socket = installChannelSocket()
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  answerServer('GET', '/channels/channel-1/messages', { status: 200, body: HISTORY })
  answerServer('GET', '/channels/channel-1/people', { status: 200, body: PEOPLE })
  await startApp({ initialUrl: '/' })

  socket.refuseUpgrades('Received bad response code from server: 426.')
  await fireEvent.press(await screen.findByText('Welcome'))

  expect(await screen.findByRole('header', { name: 'Update Phon' })).toBeOnTheScreen()
  expect(screen.queryByRole('button', { name: 'Send' })).not.toBeOnTheScreen()
})
