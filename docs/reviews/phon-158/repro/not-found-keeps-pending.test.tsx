import type { ChannelHistory, ChannelList, ChannelPeople, Member } from '@phon/api-types'
import { act, fireEvent, screen, testRouter } from 'expo-router/testing-library'
import { saveSession } from '../../../../apps/app/src/api/session'
import { markUrgentSetupSeen } from '../../../../apps/app/src/urgent-setup'
import { installChannelSocket } from '../../../../apps/app/test/router/channel-socket'
import { layOutChat } from '../../../../apps/app/test/router/chat-layout'
import { answerServer, holdServer } from '../../../../apps/app/test/router/fakes'
import { startApp } from '../../../../apps/app/test/router/start-app'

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

const EMPTY: ChannelHistory = { messages: [], authors: [] }
const PEOPLE: ChannelPeople = { people: [] }

const { fireGestureHandler, getByGestureTestId } = jest.requireActual<
  typeof import('react-native-gesture-handler/jest-utils')
>('react-native-gesture-handler/lib/module/jestUtils')

const field = () => screen.getByPlaceholderText('Type a message...')
const tapSend = () =>
  act(async () => {
    fireGestureHandler(getByGestureTestId('GC_SEND_TOUCHABLE'), [
      { pointerInside: true },
      { pointerInside: true },
    ])
  })

test('a pending not-sent message is cleared when history answers 404 not-found', async () => {
  const socket = installChannelSocket()
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  answerServer('GET', '/channels/channel-1/messages', { status: 200, body: EMPTY })
  answerServer('GET', '/channels/channel-1/people', { status: 200, body: PEOPLE })
  answerServer('GET', '/channels/channel-1/alerts', {
    status: 200,
    body: { level: 'mentions', choices: ['mentions', 'off'] },
  })
  await startApp({ initialUrl: '/' })
  await fireEvent.press(await screen.findByText('Welcome'))
  await screen.findByRole('button', { name: 'Send' })
  await layOutChat()

  await fireEvent.changeText(field(), 'Pending before eviction')
  await tapSend()
  await socket.drop()
  await layOutChat()
  expect(screen.getByText('Not sent')).toBeOnTheScreen()

  await fireEvent.press(screen.getByRole('button', { name: 'Alerts' }))
  await screen.findByText('Alert level')
  answerServer('GET', '/channels/channel-1/messages', {
    status: 404,
    body: { problem: 'not-found' },
  })
  await testRouter.back()
  await layOutChat()
  expect(screen.getByText('This channel is not available')).toBeOnTheScreen()

  await fireEvent.press(screen.getByRole('button', { name: 'Alerts' }))
  await screen.findByText('Alert level')
  const history = holdServer('GET', '/channels/channel-1/messages')
  await testRouter.back()
  await layOutChat()

  expect(field()).toHaveDisplayValue('')
  expect(screen.queryByText('Not sent')).toBeNull()
  await history.answer(0, { status: 404, body: { problem: 'not-found' } })
})
