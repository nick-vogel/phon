import type { ChannelHistory, ChannelPeople, Message } from '@phon/api-types'
import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library'
import { AppState } from 'react-native'
import { message } from '../fixtures'
import { tapSend } from './bubble-gestures'
import { installChannelSocket } from './channel-socket'
import { layOutChat } from './chat-layout'
import { answerServer, serverRequests } from './fakes'
import { signIn } from './signed-in'
import { startApp } from './start-app'

// A channel's connection that dies without closing (phon#95). What this test cannot observe, and
// the Simulator walk that covers it: see `startApp` and `chat-layout.ts`.

const PEOPLE: ChannelPeople = { people: [{ personId: 'person-2', name: 'Bea Example' }] }
const QUESTION = message({ body: 'Who is bringing the coffee?' })
const MISSED = message({ id: 'message-2', body: 'Doors open at 8:30' })

function serverHolds(messages: Message[]) {
  const body: ChannelHistory = {
    messages,
    authors: [{ personId: 'person-2', name: 'Bea Example', avatar: null }],
  }
  answerServer('GET', '/channels/channel-1/messages', { status: 200, body })
}

// React Native's Jest preset mocks `AppState`, so the listeners the app gave it are here.
const listening = AppState.addEventListener as jest.Mock

beforeEach(() => {
  listening.mockClear()
})

/** The phone leaves the app and comes back to it. */
async function wake() {
  await act(async () => {
    for (const state of ['background', 'active']) {
      for (const [event, listener] of listening.mock.calls) {
        if (event === 'change') listener(state)
      }
    }
  })
}

const historyReads = () =>
  serverRequests.filter(({ route }) => route === 'GET /channels/channel-1/messages').length

async function openChannel() {
  await signIn({ people: PEOPLE })
  serverHolds([QUESTION])
  await startApp({ initialUrl: '/channels/channel-1' })
  await screen.findByRole('button', { name: 'Send' })
  await layOutChat()
}

/** Passes time second by second, so the answer to each ping arrives before the next timer. */
async function tick(seconds: number) {
  for (let second = 0; second < seconds; second += 1) {
    await act(async () => {
      jest.advanceTimersByTime(1000)
    })
  }
}

/** Passes the time, and then the seconds the chat takes to draw what came. */
async function pass(seconds: number) {
  await tick(seconds)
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

test('phon#219: a connection that died without closing is opened again within 6 seconds of the app coming back', async () => {
  const socket = installChannelSocket()
  await openChannel()
  socket.goSilent()
  serverHolds([QUESTION, MISSED])
  await pass(3)

  await wake()
  // 5 seconds for the ping's answer and 1 before the reconnect.
  await tick(6)

  expect(socket.upgradeHeaders).toHaveLength(2)
  await layOutChat()
  expect(await screen.findByText('Doors open at 8:30')).toBeOnTheScreen()
})

test('phon#219: a working connection is asked and kept each time the app comes back, with no history read', async () => {
  const socket = installChannelSocket()
  await openChannel()
  const reads = historyReads()
  expect(reads).toBeGreaterThan(0)

  for (let time = 1; time <= 3; time += 1) {
    await wake()
    await pass(7)
    expect(socket.pings()).toBe(time)
  }

  expect(socket.upgradeHeaders).toHaveLength(1)
  expect(historyReads()).toBe(reads)
})

test('phon#219: a message sent while the app asks keeps its 15 seconds before it shows as not sent', async () => {
  const socket = installChannelSocket()
  await openChannel()
  socket.goSilent()
  await wake()
  expect(socket.pings()).toBe(1)
  await tick(2)

  await fireEvent.changeText(screen.getByPlaceholderText('Type a message...'), 'I can bring it')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled())
  await tapSend()
  const sentAt = Date.now()
  await layOutChat()
  await tick(Math.floor((sentAt + 14_500 - Date.now()) / 1000))
  expect(socket.sent).toHaveLength(1)
  expect(screen.getByText('Sending')).toBeOnTheScreen()

  await tick(3)
  expect(screen.getByText('Not sent')).toBeOnTheScreen()
  expect(socket.upgradeHeaders).toHaveLength(2)
})
