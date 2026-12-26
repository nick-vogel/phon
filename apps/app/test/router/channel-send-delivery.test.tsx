import type { ChannelHistory, ChannelList, ChannelPeople, Member, Message } from '@phon/api-types'
import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library'
import { saveSession } from '../../src/api/session'
import { markUrgentSetupSeen } from '../../src/urgent-setup'
import { longPressTheBubble } from './bubble-gestures'
import { installChannelSocket } from './channel-socket'
import { layOutChat } from './chat-layout'
import { answerServer } from './fakes'
import { startApp } from './start-app'

// A message the member sends shows until the server's answer for it arrives: the stored message,
// or an error that says it was not sent. A message whose answer never comes, because the socket
// dropped or went quiet, shows as not sent with its text, and can be sent again with the same
// client ID, which the server stores once (phon#75). What these tests cannot observe, and the
// Simulator walk that covers them: see `startApp` and `chat-layout.ts`. Nor can they change a
// phone's network, so a socket that stays open after the phone moves networks is for a phone.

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

/** The stored copy of a send, as the server echoes it. */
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

async function openChannel() {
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
  return socket
}

const { fireGestureHandler, getByGestureTestId } = jest.requireActual<
  typeof import('react-native-gesture-handler/jest-utils')
>('react-native-gesture-handler/lib/module/jestUtils')

/** Types the message and taps Send, whose button is a Gesture Handler gesture. */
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

/** The screen opens a new socket now, as the Reconnect button asks, and reads the history again. */
async function reconnect() {
  await fireEvent.press(screen.getByRole('button', { name: 'Reconnect' }))
  await layOutChat()
}

test('a send carries a client ID, shows as sending, and once its echo arrives shows once', async () => {
  const socket = await openChannel()

  const frame = await send(socket)
  expect(frame.clientId).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
  expect(screen.getByText(BODY)).toBeOnTheScreen()
  expect(screen.getByText('Sending')).toBeOnTheScreen()

  await socket.deliver({ type: 'message', message: storedCopy({ clientId: frame.clientId }) })
  await layOutChat()

  expect(screen.getAllByText(BODY)).toHaveLength(1)
  expect(screen.queryByText('Sending')).toBeNull()
  expect(screen.queryByText('Not sent')).toBeNull()
})

test('each send gets its own client ID', async () => {
  const socket = await openChannel()

  const first = await send(socket, 'First')
  const second = await send(socket, 'Second')

  expect(first.clientId).not.toBe(second.clientId)
})

test('a send the server could not store shows as not sent with its text, and Send again sends it with the same ID', async () => {
  const socket = await openChannel()
  const frame = await send(socket)

  await socket.deliver({
    type: 'error',
    reason: 'The message was not sent. Try again.',
    clientId: frame.clientId,
  })
  await layOutChat()

  expect(screen.getByText(BODY)).toBeOnTheScreen()
  expect(screen.getByText('Not sent')).toBeOnTheScreen()
  expect(screen.getByText('The message was not sent. Try again.')).toBeOnTheScreen()
  await longPressTheBubble()
  await fireEvent.press(await screen.findByRole('button', { name: 'Send again' }))
  await layOutChat()
  expect(socket.sent.at(-1)).toEqual(frame)
  expect(screen.getByText('Sending')).toBeOnTheScreen()
})

test('a not-sent message can be discarded', async () => {
  const socket = await openChannel()
  const frame = await send(socket)
  await socket.deliver({ type: 'error', reason: 'Refused', clientId: frame.clientId })
  await layOutChat()

  await longPressTheBubble()
  await fireEvent.press(await screen.findByRole('button', { name: 'Discard' }))
  await layOutChat()

  expect(screen.queryByText(BODY)).toBeNull()
})

test("a send's not-sent notice goes once Send again stores it", async () => {
  const socket = await openChannel()
  const frame = await send(socket)
  await socket.deliver({
    type: 'error',
    reason: 'The message was not sent. Try again.',
    clientId: frame.clientId,
  })
  await layOutChat()
  expect(screen.getByText('The message was not sent. Try again.')).toBeOnTheScreen()

  await longPressTheBubble()
  await fireEvent.press(await screen.findByRole('button', { name: 'Send again' }))
  await socket.deliver({ type: 'message', message: storedCopy({ clientId: frame.clientId }) })
  await layOutChat()

  expect(screen.getAllByText(BODY)).toHaveLength(1)
  expect(screen.queryByText('Not sent')).toBeNull()
  expect(screen.queryByText('The message was not sent. Try again.')).toBeNull()
})

test("a send's not-sent notice goes once the send is discarded", async () => {
  const socket = await openChannel()
  const frame = await send(socket)
  await socket.deliver({ type: 'error', reason: 'Refused', clientId: frame.clientId })
  await layOutChat()
  expect(screen.getByText('Refused')).toBeOnTheScreen()

  await longPressTheBubble()
  await fireEvent.press(await screen.findByRole('button', { name: 'Discard' }))
  await layOutChat()

  expect(screen.queryByText('Refused')).toBeNull()
})

test("a send's not-sent notice goes once its stored copy arrives", async () => {
  const socket = await openChannel()
  const frame = await send(socket)
  await socket.deliver({ type: 'error', reason: 'Refused', clientId: frame.clientId })
  await layOutChat()
  expect(screen.getByText('Refused')).toBeOnTheScreen()

  await socket.deliver({ type: 'message', message: storedCopy({ clientId: frame.clientId }) })
  await layOutChat()

  expect(screen.queryByText('Refused')).toBeNull()
})

test("another send stored leaves the latest send's not-sent notice in place", async () => {
  const socket = await openChannel()
  const first = await send(socket, 'First')
  await socket.deliver({ type: 'error', reason: 'Refused', clientId: first.clientId })
  const second = await send(socket, 'Second')
  await socket.deliver({
    type: 'error',
    reason: 'The message was not sent. Try again.',
    clientId: second.clientId,
  })
  await layOutChat()

  await socket.deliver({
    type: 'message',
    message: storedCopy({ body: 'First', clientId: first.clientId }),
  })
  await layOutChat()

  expect(screen.getByText('The message was not sent. Try again.')).toBeOnTheScreen()
})

test('a send whose socket drops before the server stores it shows as not sent, with its text, after the reconnect too', async () => {
  const socket = await openChannel()
  const frame = await send(socket)

  await socket.drop()
  await layOutChat()

  expect(screen.getByText(BODY)).toBeOnTheScreen()
  expect(screen.getByText('Not sent')).toBeOnTheScreen()
  socket.restore()
  await reconnect()
  expect(screen.getByText(BODY)).toBeOnTheScreen()
  expect(screen.getByText('Not sent')).toBeOnTheScreen()
  await longPressTheBubble()
  await fireEvent.press(await screen.findByRole('button', { name: 'Send again' }))
  expect(socket.sent.at(-1)).toEqual(frame)
})

test('a send the server stored, whose echo the dropped socket lost, never shows as not sent after the reconnect', async () => {
  const socket = await openChannel()
  const frame = await send(socket)

  await socket.drop()
  await layOutChat()
  expect(frame.clientId).toBeDefined()
  expect(screen.getByText('Not sent')).toBeOnTheScreen()
  answerServer('GET', '/channels/channel-1/messages', {
    status: 200,
    body: { messages: [storedCopy({ clientId: frame.clientId })], authors: [] },
  })
  socket.restore()
  await reconnect()

  expect(screen.getAllByText(BODY)).toHaveLength(1)
  expect(screen.queryByText('Not sent')).toBeNull()
  expect(screen.queryByText('Sending')).toBeNull()
})

test("another person's message with the same client ID does not settle the member's send", async () => {
  const socket = await openChannel()
  const frame = await send(socket)

  await socket.deliver({
    type: 'message',
    message: storedCopy({ id: 'message-2', authorId: 'person-2', clientId: frame.clientId }),
  })
  await layOutChat()

  expect(screen.getAllByText(BODY)).toHaveLength(2)
  expect(screen.getByText('Sending')).toBeOnTheScreen()
})

test('a send echoed before the member is read is settled once the read lands, not shown twice as not sent', async () => {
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
  await reconnect()
  await act(async () => {
    jest.advanceTimersByTime(15_000)
  })
  await layOutChat()

  expect(screen.getAllByText(BODY)).toHaveLength(1)
  expect(screen.queryByText('Not sent')).toBeNull()
  expect(screen.queryByText('Sending')).toBeNull()
})

test('a send echoed and then pinned before the member is read is settled once the read lands, not shown twice as not sent', async () => {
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
  await socket.deliver({
    type: 'updated',
    message: storedCopy({ pinned: { at: new Date().toISOString(), by: 'person-2' } }),
  })
  await layOutChat()

  answerServer('GET', '/me', { status: 200, body: MEMBER })
  await reconnect()
  await act(async () => {
    jest.advanceTimersByTime(15_000)
  })
  await layOutChat()

  expect(screen.getAllByText(BODY)).toHaveLength(1)
  expect(screen.queryByText('Not sent')).toBeNull()
})

test('a send no answer comes for shows as not sent once the wait is over', async () => {
  const socket = await openChannel()
  await send(socket)

  await act(async () => {
    jest.advanceTimersByTime(15_000)
  })
  await layOutChat()

  expect(screen.getByText(BODY)).toBeOnTheScreen()
  expect(screen.getByText('Not sent')).toBeOnTheScreen()
})

test('an echo from a server that sends no client ID back still settles the send', async () => {
  const socket = await openChannel()
  await send(socket)
  expect(screen.getByText('Sending')).toBeOnTheScreen()

  await socket.deliver({ type: 'message', message: storedCopy() })
  await layOutChat()

  expect(screen.getAllByText(BODY)).toHaveLength(1)
  expect(screen.queryByText('Sending')).toBeNull()
})

test('a repeated send the author deleted from another phone is settled, not shown', async () => {
  const socket = await openChannel()
  const frame = await send(socket)
  await socket.deliver({ type: 'error', reason: 'Refused', clientId: frame.clientId })
  await layOutChat()
  expect(screen.getByText(BODY)).toBeOnTheScreen()
  expect(screen.getByText('Not sent')).toBeOnTheScreen()

  await socket.deliver({ type: 'removed', messageId: 'message-1', clientId: frame.clientId })
  await layOutChat()

  expect(screen.queryByText(BODY)).toBeNull()
  expect(screen.queryByText('Refused')).toBeNull()
})

// phon#120: the history read before a person's first message carries no photo of theirs, and the
// people list carries none at all, so the live message brings it.
test("a new author's first live message shows their photo, and one sent with none shows initials", async () => {
  const photo = 'https://avatars.example/bea.jpg'
  const socket = await openChannel()
  answerServer('GET', '/channels/channel-1/people', {
    status: 200,
    body: {
      people: [
        { personId: 'person-2', name: 'Bea Example' },
        { personId: 'person-3', name: 'Cy Stone' },
      ],
    },
  })

  await socket.deliver({
    type: 'message',
    message: storedCopy({ id: 'message-2', authorId: 'person-2' }),
    authorAvatar: photo,
  })
  await socket.deliver({
    type: 'message',
    message: storedCopy({ id: 'message-3', authorId: 'person-3', body: 'I will be there' }),
  })
  await layOutChat()

  const photos = screen.container
    .queryAll((element) => element.type === 'Image')
    .map((image) => image.props.source)
  expect(photos).toContainEqual({ uri: photo })
  expect(screen.queryByText('BE')).toBeNull()
  expect(screen.getByText('CS')).toBeOnTheScreen()
})
