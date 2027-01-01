import type { Message } from '@phon/api-types'
import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library'
import { AppState } from 'react-native'
import { clearSession } from '../../src/api/session'
import { message } from '../fixtures'
import { installChannelSocket } from './channel-socket'
import { layOutChat } from './chat-layout'
import { answerServer, serverRequests } from './fakes'
import { signIn } from './signed-in'
import { startApp } from './start-app'

// The order a channel's photos are asked for, on the real chat library and its list. What these
// tests cannot observe: how many rows fit a phone's screen, and how long a real download takes.

const mockAsked: string[] = []
const mockRunning = new Map<string, { arrive: () => void; fail: () => void }>()

jest.mock('expo-file-system', () => {
  class Directory {
    readonly uri: string
    exists = false
    constructor(parent: { uri: string }, name: string) {
      this.uri = `${parent.uri}/${name}`
    }
    create() {}
  }
  class File {
    readonly uri: string
    readonly exists = false
    constructor(directory: { uri: string }, name: string) {
      this.uri = `${directory.uri}/${name}`
    }
    static downloadFileAsync(url: string, destination: File) {
      const id = url.split('/').at(-1) ?? ''
      mockAsked.push(id)
      return new Promise((resolve, reject) =>
        mockRunning.set(id, {
          arrive: () => resolve(destination),
          fail: () => reject(new Error('The connection dropped')),
        }),
      )
    }
    async move() {}
    delete() {}
  }
  return { Directory, File, Paths: { cache: { uri: 'file:///cache' } } }
})

/** Messages `m1` to `m<count>`, oldest first, each with a photo `p<n>` and the text `caption <n>`. */
function photoMessages(count: number): Message[] {
  return Array.from({ length: count }, (_, index) =>
    message({
      id: `m${index + 1}`,
      body: `caption ${index + 1}`,
      sentAt: new Date(Date.UTC(2026, 11, 1, 9, index)).toISOString(),
      image: { id: `p${index + 1}`, contentType: 'image/jpeg' },
    }),
  )
}

const MESSAGES = photoMessages(30)

/** The photos of the rows the list has drawn, some of them past the screen's edges. */
const drawnPhotos = (messages: Message[]) =>
  messages.flatMap(({ image, body }) => (image && screen.queryByText(body) ? [image.id] : []))

/** Ends the download that has run the longest: its bytes arrive, or the connection drops. */
const oneEnds = (how: 'arrive' | 'fail') =>
  act(async () => {
    const [id] = mockRunning.keys()
    if (id === undefined) throw new Error('Nothing is downloading')
    mockRunning.get(id)?.[how]()
    mockRunning.delete(id)
  })

/** Every download that runs ends at once, and so do the ones asked for in their place. */
const allArrive = async () => {
  while (mockRunning.size > 0) {
    await act(async () => {
      const running = [...mockRunning.values()]
      mockRunning.clear()
      for (const { arrive } of running) arrive()
    })
  }
}

async function openChannel(query = '', messages = MESSAGES) {
  const socket = installChannelSocket()
  await signIn({ history: { messages, authors: [] } })
  await startApp({ initialUrl: `/channels/channel-1${query}` })
  await layOutChat()
  await waitFor(() => expect(mockAsked.length).toBeGreaterThan(0))
  return socket
}

/** Scrolls the list to its oldest messages. */
async function scrollToOldest() {
  const [list] = screen
    .getByTestId('GC_CONTENT')
    .queryAll((element) => element.type === 'RCTScrollView')
  if (list === undefined) throw new Error('The message list is not drawn')
  await fireEvent.scroll(list, {
    nativeEvent: {
      contentOffset: { x: 0, y: 0 },
      contentSize: { width: 390, height: 24_000 },
      layoutMeasurement: { width: 390, height: 800 },
    },
  })
  await act(async () => jest.advanceTimersByTime(1000))
}

beforeEach(() => {
  AppState.currentState = 'active'
  mockAsked.length = 0
})
// `src/api/images.ts` joins a download that still runs, the next test's included.
afterEach(allArrive)

test('the photos on screen are asked for before older ones, a few at once, until all are', async () => {
  await openChannel()
  expect(mockAsked).toEqual(['p30', 'p29', 'p28', 'p27'])
  // The read marker still hears of the rows on screen, beside the photo queue.
  expect(serverRequests.map(({ route }) => route)).toContain('PUT /channels/channel-1/read')

  await scrollToOldest()
  await allArrive()

  // The oldest is on screen now, and `p26` was the next in line.
  expect(mockAsked.indexOf('p1')).toBeLessThan(mockAsked.indexOf('p26'))
  expect([...mockAsked].sort()).toEqual(MESSAGES.map(({ image }) => image?.id).sort())
})

test('a message opened from a notification has its photo asked for first', async () => {
  await openChannel('?messageId=m9')
  expect(mockAsked[0]).toBe('p9')
  expect(mockAsked).toHaveLength(4)
})

test('a notification for a message without a photo has photos in its opening rows asked for', async () => {
  const messages = MESSAGES.map((m) => (m.id === 'm9' ? { ...m, image: null } : m))
  await openChannel('?messageId=m9', messages)

  expect(screen.getByText('caption 9')).toBeOnTheScreen()
  const drawn = drawnPhotos(messages)
  expect(drawn).not.toContain('p30')
  expect(mockAsked.slice(0, 4).filter((id) => drawn.includes(id))).not.toEqual([])
})

test('a notification photo that failed waits behind the photos the person scrolled to', async () => {
  const socket = await openChannel('?messageId=m26')
  expect(mockAsked[0]).toBe('p26')
  await oneEnds('fail')
  await scrollToOldest()
  await socket.deliver({
    type: 'reactions',
    messageId: 'm29',
    reactions: [{ emoji: '👍', personIds: ['person-1'] }],
  })
  const drawn = drawnPhotos(MESSAGES)
  expect(drawn).not.toContain('p26')

  const next = mockAsked.length
  await oneEnds('arrive')
  expect(drawn).toContain(mockAsked[next])
  await allArrive()
  expect(mockAsked.filter((id) => id === 'p26')).toHaveLength(2)
})

test('coming back from Alerts asks for a photo in the rows it opens at', async () => {
  const { router } = require('expo-router')
  await openChannel()
  await scrollToOldest()
  await act(async () => router.push('/channel-alerts?channelId=channel-1&name=Welcome'))
  await allArrive()
  expect(mockAsked).toHaveLength(4)

  const messages = photoMessages(50)
  answerServer('GET', '/channels/channel-1/messages', {
    status: 200,
    body: { messages, authors: [] },
  })
  await act(async () => router.back())
  await layOutChat()

  const drawn = drawnPhotos(messages)
  expect(drawn).toContain('p50')
  expect(mockAsked.slice(4, 8).filter((id) => drawn.includes(id))).not.toEqual([])
})

type Socket = Awaited<ReturnType<typeof openChannel>>
test.each<[string, (socket: Socket) => Promise<void>]>([
  [
    'the person leaves the channel',
    async () => {
      const { router } = require('expo-router')
      await act(async () => router.push('/settings'))
    },
  ],
  ['the person is taken out of the channel', (socket) => socket.evict()],
  [
    'the server no longer finds the channel',
    async (socket) => {
      answerServer('GET', '/channels/channel-1/messages', { status: 404 })
      await socket.drop()
      await act(async () => jest.advanceTimersByTime(1000))
    },
  ],
  ['the session ends', () => act(() => clearSession())],
])('no more photos are asked for once %s', async (_what, ends) => {
  const socket = await openChannel()
  expect(mockAsked).toHaveLength(4)

  await ends(socket)
  await allArrive()

  expect(mockAsked).toHaveLength(4)
})
