import type { ChannelHistory, ChannelPeople, Member, Message } from '@phon/api-types'
import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library'
import { saveSession } from '../../../../apps/app/src/api/session'
import { markUrgentSetupSeen } from '../../../../apps/app/src/urgent-setup'
import { installChannelSocket } from '../../../../apps/app/test/router/channel-socket'
import { layOutChat } from '../../../../apps/app/test/router/chat-layout'
import { answerServer } from '../../../../apps/app/test/router/fakes'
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
const EMPTY: ChannelHistory = { messages: [], authors: [] }
const PEOPLE: ChannelPeople = { people: [] }
const BODY = 'Doors open at 8:30'

function storedCopy(fields: Partial<Message> = {}): Message {
  return {
    id: 'message-1',
    churchId: 'church-1',
    channelId: 'channel-1',
    authorId: 'person-1',
    body: BODY,
    sentAt: new Date().toISOString(),
    mentions: [],
    image: null,
    reactions: [],
    ...fields,
  }
}

const { fireGestureHandler, getByGestureTestId } = jest.requireActual<
  typeof import('react-native-gesture-handler/jest-utils')
>('react-native-gesture-handler/lib/module/jestUtils')

test('a send echoed and pinned before GET /me loads settles once GET /me succeeds', async () => {
  const socket = installChannelSocket()
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 500, body: { error: 'transient' } })
  answerServer('GET', '/channels/channel-1/messages', { status: 200, body: EMPTY })
  answerServer('GET', '/channels/channel-1/people', { status: 200, body: PEOPLE })
  await startApp({ initialUrl: '/channels/channel-1' })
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
  const frame = socket.sent[0]
  if (frame?.type !== 'send') throw new Error('Expected send frame')

  await socket.deliver({ type: 'message', message: storedCopy({ clientId: frame.clientId }) })
  await socket.deliver({
    type: 'updated',
    message: storedCopy({ pinned: { at: new Date().toISOString(), by: 'person-2' } }),
  })
  await layOutChat()

  answerServer('GET', '/me', { status: 200, body: MEMBER })
  await fireEvent.press(screen.getByRole('button', { name: 'Reconnect' }))
  await act(async () => {
    jest.advanceTimersByTime(15_000)
  })
  await layOutChat()

  expect(screen.getAllByText(BODY)).toHaveLength(1)
  expect(screen.queryByText('Not sent')).toBeNull()
})
