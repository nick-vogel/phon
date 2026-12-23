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

async function send(socket: ReturnType<typeof installChannelSocket>, body = BODY) {
  await fireEvent.changeText(screen.getByPlaceholderText('Type a message...'), body)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled())
  const before = socket.sent.length
  await act(async () => {
    fireGestureHandler(getByGestureTestId('GC_SEND_TOUCHABLE'), [
      { pointerInside: true },
      { pointerInside: true },
    ])
  })
  await waitFor(() => expect(socket.sent).toHaveLength(before + 1))
  await layOutChat()
  const frame = socket.sent.at(-1)
  if (frame?.type !== 'send') throw new Error('The screen sent no send frame')
  return frame
}

test('a send echoed before GET /me resolves is settled once /me lands, not duplicated as Not sent', async () => {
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

  const frame = await send(socket)
  await socket.deliver({ type: 'message', message: storedCopy({ clientId: frame.clientId }) })
  await layOutChat()

  answerServer('GET', '/me', { status: 200, body: MEMBER })
  await fireEvent.press(await screen.findByRole('button', { name: 'Reconnect' }))
  await layOutChat()

  await act(async () => {
    jest.advanceTimersByTime(15_000)
  })
  await layOutChat()

  expect(screen.getAllByText(BODY)).toHaveLength(1)
  expect(screen.queryByText('Not sent')).toBeNull()
  expect(screen.queryByText('Sending')).toBeNull()
})
