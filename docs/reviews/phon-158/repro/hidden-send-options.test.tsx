import type { ChannelHistory, ChannelList, ChannelPeople, Member } from '@phon/api-types'
import { act, fireEvent, screen, testRouter } from 'expo-router/testing-library'
import { saveSession } from '../../../../apps/app/src/api/session'
import { markUrgentSetupSeen } from '../../../../apps/app/src/urgent-setup'
import { installChannelSocket } from '../../../../apps/app/test/router/channel-socket'
import { layOutChat } from '../../../../apps/app/test/router/chat-layout'
import { answerServer, openLink } from '../../../../apps/app/test/router/fakes'
import { startApp } from '../../../../apps/app/test/router/start-app'

const ADMIN: Member = {
  personId: 'person-1',
  name: 'Ada Example',
  role: 'admin',
  canCreate: [],
  canAssignRoles: true,
  canReadOversight: true,
  canMarkUrgent: true,
  canManageBirthdates: false,
  canModerate: true,
}

const CHANNELS: ChannelList = {
  channels: [{ id: 'channel-1', name: 'Welcome', kind: 'open', canPost: true, leads: true }],
}

const EMPTY: ChannelHistory = { messages: [], authors: [] }
const PEOPLE: ChannelPeople = { people: [{ personId: 'person-1', name: 'Ada Example' }] }

const { fireGestureHandler, getByGestureTestId } = jest.requireActual<
  typeof import('react-native-gesture-handler/jest-utils')
>('react-native-gesture-handler/lib/module/jestUtils')

const field = () => screen.getByPlaceholderText('Type a message...')
const choice = (name: string) => screen.getByRole('switch', { name })
const tapSend = () =>
  act(async () => {
    fireGestureHandler(getByGestureTestId('GC_SEND_TOUCHABLE'), [
      { pointerInside: true },
      { pointerInside: true },
    ])
  })

async function openLeadingChannel() {
  const socket = installChannelSocket()
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: ADMIN })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  answerServer('GET', '/channels/channel-1/messages', { status: 200, body: EMPTY })
  answerServer('GET', '/channels/channel-1/people', { status: 200, body: PEOPLE })
  await startApp({ initialUrl: '/' })
  await fireEvent.press(await screen.findByText('Welcome'))
  await screen.findByRole('button', { name: 'Send' })
  await layOutChat()
  return socket
}

test('hidden Urgent option is not sent after canMarkUrgent becomes false on refocus', async () => {
  const socket = await openLeadingChannel()
  await fireEvent.changeText(field(), 'Hello team')
  await fireEvent.press(choice('Urgent'))
  expect(choice('Urgent')).toBeChecked()

  answerServer('GET', '/people', {
    status: 200,
    body: { people: [{ personId: 'person-1', name: 'Ada Example', role: 'admin' }] },
  })
  answerServer('PUT', '/people/person-1/role', { status: 204 })
  await openLink('phon://roles')
  const memberRow = await screen.findByLabelText('Member for Ada Example')
  answerServer('GET', '/me', {
    status: 200,
    body: { ...ADMIN, role: 'member', canAssignRoles: false, canMarkUrgent: false },
  })
  await fireEvent.press(memberRow)

  await testRouter.back()
  await layOutChat()

  expect(screen.queryByRole('switch', { name: 'Urgent' })).toBeNull()
  await tapSend()
  expect(socket.sent).toHaveLength(1)
  expect(socket.sent[0]).not.toHaveProperty('urgent')
})

test('hidden Team announcement option is not sent after leads param drops on same channel', async () => {
  const socket = await openLeadingChannel()
  await fireEvent.changeText(field(), 'Hello team')
  await fireEvent.press(choice('Team announcement'))
  expect(choice('Team announcement')).toBeChecked()

  await openLink('phon://channels/channel-1?name=Welcome')
  await layOutChat()

  expect(screen.queryByRole('switch', { name: 'Team announcement' })).toBeNull()
  await tapSend()
  expect(socket.sent).toHaveLength(1)
  expect(socket.sent[0]).not.toHaveProperty('teamAnnouncement')
})
