#!/bin/sh
set -eu
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
tree=$(TMPDIR="$tmp" node scripts/scratch-tree.mjs)
cd "$tree/apps/app"
cat > test/router/photo-priority.test.tsx <<'TEST'
import type { Message } from '@phon/api-types'
import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library'
import { AppState } from 'react-native'
import { member, message } from '../fixtures'
import { installChannelSocket } from './channel-socket'
import { layOutChat } from './chat-layout'
import { answerServer, tapPush } from './fakes'
import { signIn } from './signed-in'
import { startApp } from './start-app'

// The order a channel's photos are asked for, on the real chat library and its list. What these
// tests cannot observe: how many rows fit a phone's screen, and how long a real download takes.

const mockAsked: string[] = []
const mockRunning = new Map<string, () => void>()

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
      return new Promise((resolve, reject) => {
        mockRunning.set(id, () => {
          if (id === mockFailure) reject(new Error("download failed"))
          else resolve(destination)
        })
      })
    }
    async move() {}
    delete() {}
  }
  return { Directory, File, Paths: { cache: { uri: 'file:///cache' } } }
})

/** Thirty messages, `m1` the oldest, each with a photo `p<n>`. */
const MESSAGES: Message[] = Array.from({ length: 30 }, (_, index) =>
  message({
    body: `caption ${index + 1}`,
    id: `m${index + 1}`,
    sentAt: new Date(Date.UTC(2026, 11, 1, 9, index)).toISOString(),
    image: { id: `p${index + 1}`, contentType: 'image/jpeg' },
  }),
)

/** Ends the download that has run the longest, as its bytes arriving do. */
const oneArrives = () =>
  act(async () => {
    const [id] = mockRunning.keys()
    if (id === undefined) throw new Error('Nothing is downloading')
    mockRunning.get(id)?.()
    mockRunning.delete(id)
  })

const allArrive = async () => {
  while (mockRunning.size > 0) await oneArrives()
}

async function openChannel(query = '') {
  const socket = installChannelSocket()
  await signIn({ history: { messages: MESSAGES, authors: [] } })
  await startApp({ initialUrl: `/channels/channel-1${query}` })
  await layOutChat()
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
  mockFailure = undefined
})
// `src/api/images.ts` joins a download that still runs, the next test's included.
afterEach(allArrive)

let mockFailure: string | undefined

async function openPush(messageId: string, messages: Message[]) {
  const socket = installChannelSocket()
  await signIn({
    me: member({ flags: { release_push_taps: true } }),
    history: { messages, authors: [] },
  })
  await tapPush({ channelId: 'channel-1', messageId })
  const app = await startApp()
  await waitFor(() => expect(app.getPathname()).toBe('/channels/channel-1'))
  await layOutChat()
  return socket
}

function renderedPhotos(messages: Message[]) {
  return messages.flatMap(({ image, body }) =>
    image && screen.queryByText(body) ? [image.id] : [],
  )
}

test('a rendered photo is in the first batch after returning from Alerts', async () => {
  const { router } = require('expo-router')
  await openChannel()
  await scrollToOldest()
  await act(async () => router.push('/channel-alerts?channelId=channel-1&name=Welcome'))
  await allArrive()
  expect(mockAsked).toHaveLength(4)
  const latest = Array.from({ length: 20 }, (_, i) =>
    message({
      id: `m${31 + i}`,
      body: `caption ${31 + i}`,
      sentAt: new Date(Date.UTC(2026, 11, 1, 9, i + 30)).toISOString(),
      image: { id: `p${31 + i}`, contentType: 'image/jpeg' },
    }),
  )
  answerServer('GET', '/channels/channel-1/messages', {
    status: 200,
    body: { messages: [...MESSAGES, ...latest], authors: [] },
  })
  await act(async () => router.back())
  await layOutChat()
  expect(screen.getByText('caption 50')).toBeOnTheScreen()
  const rendered = renderedPhotos([...MESSAGES, ...latest])
  const batch = mockAsked.slice(4, 8)
  expect(batch).toEqual(expect.arrayContaining([expect.stringMatching(new RegExp(`^(${rendered.join("|")})$`))]))
})

test('a push to text gives a first-batch slot to a photo in the opening rows', async () => {
  const messages = MESSAGES.map((m) => m.id === 'm9' ? { ...m, image: null } : m)
  await openPush('m9', messages)
  expect(screen.getByText('caption 9')).toBeOnTheScreen()
  expect(screen.getByText('caption 10')).toBeOnTheScreen()
  const rendered = renderedPhotos(messages)
  const first = mockAsked.slice(0, 4)
  expect(first).toEqual(expect.arrayContaining([expect.stringMatching(new RegExp(`^(${rendered.join("|")})$`))]))
})

test('after a failed first request and a scroll, the next slot goes to a visible photo', async () => {
  mockFailure = 'p26'
  const socket = await openPush('m26', MESSAGES)
  expect(mockAsked[0]).toBe('p26')
  await oneArrives()
  mockFailure = undefined
  await scrollToOldest()
  await socket.deliver({
    type: 'reactions',
    messageId: 'm29',
    reactions: [{ emoji: '👍', personIds: ['person-1'] }],
  })
  const rendered = renderedPhotos(MESSAGES)
  expect(rendered).toContain('p1')
  expect(rendered).not.toContain('p26')
  const next = mockAsked.length
  await oneArrives()
  await allArrive()
  expect(mockAsked.filter((id) => id === 'p26')).toHaveLength(2)
  expect(rendered).toContain(mockAsked[next])
})
TEST
pnpm exec jest --runInBand --silent --runTestsByPath test/router/photo-priority.test.tsx "$@"
