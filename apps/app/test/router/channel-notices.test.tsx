import type { ChannelHistory, ChannelList, ChannelPeople, Member, Message } from '@phon/api-types'
import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library'
import { AccessibilityInfo } from 'react-native'
import { saveSession } from '../../src/api/session'
import { markUrgentSetupSeen } from '../../src/urgent-setup'
import { longPressTheBubble } from './bubble-gestures'
import { installChannelSocket } from './channel-socket'
import { layOutChat } from './chat-layout'
import { answerServer, holdServer } from './fakes'
import { startApp } from './start-app'

// Which notice the channel screen shows is true now: a drop's while the connection is down, a
// failed read's until that read lands, and a refused send's or reaction's until the thing it says
// is over. What was not sent stays marked as not sent after its notice goes (phon#94, phon#96,
// phon#97). What these tests cannot observe, and the Simulator walk that covers them: see
// `startApp` and `chat-layout.ts`.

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
const QUESTION: Message = {
  id: 'message-1',
  churchId: 'church-1',
  channelId: 'channel-1',
  authorId: 'person-2',
  body: 'Who is bringing the coffee?',
  sentAt: '2026-12-01T09:01:00.000Z',
  mentions: [],
  image: null,
  reactions: [{ emoji: '👍', personIds: ['person-2'] }],
}
const HISTORY: ChannelHistory = {
  messages: [QUESTION],
  authors: [{ personId: 'person-2', name: 'Bea Example', avatar: null }],
}
const PEOPLE: ChannelPeople = { people: [{ personId: 'person-2', name: 'Bea Example' }] }
const MESSAGES_PATH = '/channels/channel-1/messages'

const DROPPED = 'Disconnected from live messages'
const RETRY_FAILED = 'Live messages could not connect'
const NOT_LOADED = 'This channel could not be loaded'
const MESSAGE_REFUSED = 'Not connected. The message was not sent.'
const REACTION_REFUSED = 'Not connected. The reaction was not sent.'

const failure = { status: 500, body: { error: 'transient' } }
const loaded = { status: 200, body: HISTORY }

/** Signs the member in with a server that answers everything the channel screen reads. */
async function signIn() {
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  answerServer('GET', MESSAGES_PATH, loaded)
  answerServer('GET', '/channels/channel-1/people', { status: 200, body: PEOPLE })
}

async function openChannel() {
  await startApp({ initialUrl: '/channels/channel-1' })
  await screen.findByRole('button', { name: 'Send' })
  await layOutChat()
}

const { fireGestureHandler, getByGestureTestId } = jest.requireActual<
  typeof import('react-native-gesture-handler/jest-utils')
>('react-native-gesture-handler/lib/module/jestUtils')

/** Types the message and taps Send, whose button is a Gesture Handler gesture. */
async function send(body: string) {
  await fireEvent.changeText(screen.getByPlaceholderText('Type a message...'), body)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled())
  await act(async () => {
    fireGestureHandler(getByGestureTestId('GC_SEND_TOUCHABLE'), [
      { pointerInside: true },
      { pointerInside: true },
    ])
  })
  await layOutChat()
}

async function elapse(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms)
  })
  await layOutChat()
}

async function reconnect() {
  await fireEvent.press(screen.getByRole('button', { name: 'Reconnect' }))
  await layOutChat()
}

test('phon#94: the notice of a send tapped before the channel connects goes once it connects, and the text stays', async () => {
  const socket = installChannelSocket()
  socket.hold()
  await signIn()
  await openChannel()

  await send('Doors open at 8:30')
  expect(screen.getByText(MESSAGE_REFUSED)).toBeOnTheScreen()

  await socket.accept()
  await layOutChat()

  expect(screen.queryByText(MESSAGE_REFUSED)).toBeNull()
  expect(screen.getByPlaceholderText('Type a message...')).toHaveDisplayValue('Doors open at 8:30')
})

test("phon#94: a server error's notice goes once the member's next message goes out, and the refused reaction still shows as not sent", async () => {
  const socket = installChannelSocket()
  await signIn()
  await openChannel()

  await fireEvent.press(screen.getByRole('button', { name: '👍, 1 person' }))
  await socket.deliver({ type: 'error', reason: 'The reaction was not saved. Try again.' })
  await layOutChat()
  expect(screen.getByText('The reaction was not saved. Try again.')).toBeOnTheScreen()

  await send('I will')

  expect(screen.queryByText('The reaction was not saved. Try again.')).toBeNull()
  expect(screen.getByRole('button', { name: '👍, 1 person, Not sent' })).toBeOnTheScreen()
})

test('phon#97: the notice of a message sent again during a drop goes with the connection back, and the message stays not sent', async () => {
  const socket = installChannelSocket()
  await signIn()
  // Gesture test IDs find the last bubble that registered them, so the send is the only one.
  answerServer('GET', MESSAGES_PATH, { status: 200, body: { messages: [], authors: [] } })
  await openChannel()
  await send('I will')
  await socket.drop()
  await layOutChat()

  await longPressTheBubble()
  await fireEvent.press(await screen.findByRole('button', { name: 'Send again' }))
  expect(screen.getByText(MESSAGE_REFUSED)).toBeOnTheScreen()

  socket.restore()
  await elapse(1000)

  expect(screen.queryByText(MESSAGE_REFUSED)).toBeNull()
  expect(screen.getByText('I will')).toBeOnTheScreen()
  expect(screen.getByText('Not sent')).toBeOnTheScreen()
})

test('phon#97: the notice of a reaction during a drop goes with the connection back, and the reaction stays not sent until it is sent', async () => {
  const socket = installChannelSocket()
  await signIn()
  await openChannel()
  await socket.drop()

  await fireEvent.press(screen.getByRole('button', { name: '👍, 1 person' }))
  expect(screen.getByText(REACTION_REFUSED)).toBeOnTheScreen()

  socket.restore()
  await elapse(1000)

  expect(screen.queryByText(REACTION_REFUSED)).toBeNull()
  const unsent = screen.getByRole('button', { name: '👍, 1 person, Not sent' })
  await fireEvent.press(unsent)
  expect(socket.sent).toEqual([{ type: 'react', messageId: 'message-1', emoji: '👍' }])
  await socket.deliver({
    type: 'reactions',
    messageId: 'message-1',
    reactions: [{ emoji: '👍', personIds: ['person-2', 'person-1'] }],
  })
  await layOutChat()
  expect(screen.getByRole('button', { name: '👍, 2 people, including you' })).toBeOnTheScreen()
})

test("phon#96: through an outage a channel that is showing keeps the drop's notice while every retry fails", async () => {
  const socket = installChannelSocket()
  await signIn()
  await openChannel()
  answerServer('GET', MESSAGES_PATH, failure)

  await socket.drop()
  expect(screen.getByText(DROPPED)).toBeOnTheScreen()
  for (const wait of [1000, 2000, 4000]) {
    await elapse(wait)
    expect(screen.getByText(RETRY_FAILED)).toBeOnTheScreen()
    expect(screen.queryByText(NOT_LOADED)).toBeNull()
  }
  expect(screen.getByText('Who is bringing the coffee?')).toBeOnTheScreen()
})

test('phon#96: another notice leaves "could not be loaded" and Reconnect while the read is still failing', async () => {
  const socket = installChannelSocket()
  await signIn()
  answerServer('GET', MESSAGES_PATH, failure)
  await openChannel()
  expect(screen.getByText(NOT_LOADED)).toBeOnTheScreen()

  await socket.deliver({ type: 'error', reason: 'The message was not sent. Try again.' })
  await layOutChat()

  expect(screen.getByText('The message was not sent. Try again.')).toBeOnTheScreen()
  expect(screen.getByText(NOT_LOADED)).toBeOnTheScreen()
  answerServer('GET', MESSAGES_PATH, loaded)
  await reconnect()
  expect(screen.getByText('Who is bringing the coffee?')).toBeOnTheScreen()
  expect(screen.queryByText(NOT_LOADED)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Reconnect' })).toBeNull()
})

test('phon#96: "could not be loaded" stays while the retried read is in flight, and goes when it lands', async () => {
  installChannelSocket()
  await signIn()
  answerServer('GET', MESSAGES_PATH, failure)
  const me = holdServer('GET', '/me')
  await openChannel()
  const history = holdServer('GET', MESSAGES_PATH)
  await reconnect()
  expect(history.count).toBe(1)

  await me.answer(0, { status: 200, body: MEMBER })
  await layOutChat()
  expect(screen.getByText(NOT_LOADED)).toBeOnTheScreen()

  await history.answer(0, loaded)
  await layOutChat()
  expect(screen.queryByText(NOT_LOADED)).toBeNull()
  expect(screen.getByText('Who is bringing the coffee?')).toBeOnTheScreen()
})

test("phon#96: an older read's failure shows nothing while the newer read is in flight", async () => {
  const socket = installChannelSocket()
  socket.hold()
  await signIn()
  const history = holdServer('GET', MESSAGES_PATH)
  await openChannel()
  await elapse(5000)
  await socket.accept()
  await waitFor(() => expect(history.count).toBe(2))

  await history.answer(0, failure)
  await layOutChat()

  expect(screen.queryByText(NOT_LOADED)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Reconnect' })).toBeNull()
  await history.answer(1, failure)
  await layOutChat()
  expect(screen.getByText(NOT_LOADED)).toBeOnTheScreen()
})

test('phon#96: after a reconnect, a late member read leaves "could not be loaded" on a channel whose history never loaded', async () => {
  const socket = installChannelSocket()
  await signIn()
  answerServer('GET', MESSAGES_PATH, failure)
  const me = holdServer('GET', '/me')
  await openChannel()
  await socket.drop()
  const history = holdServer('GET', MESSAGES_PATH)
  socket.restore()
  await elapse(1000)
  expect(history.count).toBe(1)

  await me.answer(0, { status: 200, body: MEMBER })
  await layOutChat()

  expect(screen.getByText(NOT_LOADED)).toBeOnTheScreen()
  await history.answer(0, loaded)
  await layOutChat()
  expect(screen.queryByText(NOT_LOADED)).toBeNull()
})

test('phon#160: a member read that never answers says the channel could not be loaded, and is asked again only on Reconnect', async () => {
  installChannelSocket()
  await signIn()
  const me = holdServer('GET', '/me')
  await openChannel()
  expect(me.count).toBe(1)
  expect(screen.queryByText(NOT_LOADED)).toBeNull()

  await elapse(10_000)
  expect(screen.getByText(NOT_LOADED)).toBeOnTheScreen()
  // The socket stays open meanwhile, its pings answered.
  for (let second = 0; second < 60; second += 1) await elapse(1000)
  expect(me.count).toBe(1)

  await reconnect()
  expect(me.count).toBe(2)
  await me.answer(1, { status: 200, body: MEMBER })
  await layOutChat()
  expect(screen.queryByText(NOT_LOADED)).toBeNull()
  expect(screen.getByText('Who is bringing the coffee?')).toBeOnTheScreen()
})

// phon#121: iOS does not speak an alert by itself. React Native's Jest preset mocks
// `AccessibilityInfo`, so these see what the app hands the screen reader, in order; the spoken words
// are for a phone.
describe('the notices handed to the screen reader', () => {
  const announce = AccessibilityInfo.announceForAccessibility as jest.Mock
  const spoken = () => announce.mock.calls.map(([text]) => text)
  beforeEach(() => {
    announce.mockClear()
  })

  test("a drop's notice is handed over once, through retries and typing, and again on the next drop", async () => {
    const socket = installChannelSocket()
    await signIn()
    await openChannel()
    expect(spoken()).toEqual([])

    await socket.drop()
    expect(spoken()).toEqual([DROPPED])
    for (const wait of [1000, 2000, 4000]) await elapse(wait)
    // An @ opens the mention list beside the notice, which draws both again.
    await fireEvent.changeText(screen.getByPlaceholderText('Type a message...'), '@Bea')
    await layOutChat()
    expect(screen.getByRole('button', { name: '@Bea Example' })).toBeOnTheScreen()
    expect(spoken()).toEqual([DROPPED, RETRY_FAILED])

    socket.restore()
    await reconnect()
    expect(screen.queryByText(RETRY_FAILED)).toBeNull()
    await socket.drop()
    expect(spoken()).toEqual([DROPPED, RETRY_FAILED, DROPPED])
  })

  test('a notice that comes under one already showing is handed over alone', async () => {
    const socket = installChannelSocket()
    await signIn()
    answerServer('GET', MESSAGES_PATH, failure)
    await openChannel()
    expect(spoken()).toEqual([NOT_LOADED])

    await socket.deliver({ type: 'error', reason: 'The message was not sent. Try again.' })
    await layOutChat()

    expect(screen.getByText(NOT_LOADED)).toBeOnTheScreen()
    expect(spoken()).toEqual([NOT_LOADED, 'The message was not sent. Try again.'])
  })

  test('the reason a message was not sent is handed over when it takes the place of the drop', async () => {
    const socket = installChannelSocket()
    await signIn()
    await openChannel()
    await socket.drop()

    await send('Doors open at 8:30')

    expect(screen.getByText(MESSAGE_REFUSED)).toBeOnTheScreen()
    expect(spoken()).toEqual([DROPPED, MESSAGE_REFUSED])
  })
})
