import type { ChannelHistory, ChannelList, ChannelPeople, Member } from '@phon/api-types'
import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library'
import { saveSession } from '../../../../apps/app/src/api/session'
import { markUrgentSetupSeen } from '../../../../apps/app/src/urgent-setup'
import { installChannelSocket } from '../../../../apps/app/test/router/channel-socket'
import { layOutChat } from '../../../../apps/app/test/router/chat-layout'
import { answerServer } from '../../../../apps/app/test/router/fakes'
import { startApp } from '../../../../apps/app/test/router/start-app'

// The app against server-2026-12-23.1, which the rollback workflow accepts and which sends no
// client ID back. Fails at c229316, passes at 5305cee.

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
const BODY = 'Doors open at 8:30'

const { fireGestureHandler, getByGestureTestId } = jest.requireActual<
  typeof import('react-native-gesture-handler/jest-utils')
>('react-native-gesture-handler/lib/module/jestUtils')

test('a message a rolled back server stored shows once, not a second time as not sent', async () => {
  const socket = installChannelSocket()
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  answerServer('GET', '/channels/channel-1/messages', { status: 200, body: EMPTY })
  answerServer('GET', '/channels/channel-1/people', { status: 200, body: PEOPLE })
  await startApp({ initialUrl: '/' })
  await fireEvent.press(await screen.findByText('Welcome'))
  await screen.findByRole('button', { name: 'Send' })
  await layOutChat()

  await fireEvent.changeText(screen.getByPlaceholderText('Type a message...'), BODY)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled())
  await act(async () => {
    fireGestureHandler(getByGestureTestId('GC_SEND_TOUCHABLE'), [
      { pointerInside: true },
      { pointerInside: true },
    ])
  })
  await waitFor(() => expect(socket.sent).toHaveLength(1))
  await socket.deliver({
    type: 'message',
    message: {
      id: 'message-1',
      churchId: 'church-1',
      channelId: 'channel-1',
      authorId: 'person-1',
      body: BODY,
      sentAt: new Date().toISOString(),
      mentions: [],
      image: null,
      reactions: [],
    },
  })
  await act(async () => {
    jest.advanceTimersByTime(15_000)
  })
  await layOutChat()

  expect({
    copies: screen.getAllByText(BODY).length,
    notSent: screen.queryAllByText('Not sent').length,
  }).toEqual({ copies: 1, notSent: 0 })
})
