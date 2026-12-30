import type * as ChatLibrary from '@kesha-antonov/react-native-chat'
import { act, renderRouter, screen, waitFor } from 'expo-router/testing-library'
import { AppState } from 'react-native'
import ChannelScreen from '../../app/channels/[channelId]'
import { message } from '../fixtures'
import { installChannelSocket } from './channel-socket'
import { answerServer, holdServer, serverRequests } from './fakes'
import { signIn } from './signed-in'

// The message a tapped notification opens the channel at, with a stand-in for the chat library that
// draws nothing, records what the screen asks of it, and reports the one row its list would open
// at. What these tests cannot observe: the library's list drawing and moving, which an iPhone and
// an Android phone show.

type Props = ChatLibrary.ChatProps<ChatLibrary.IMessage>
interface ListProps {
  initialScrollAtEnd?: boolean
  initialScrollIndex?: { index: number; viewPosition: number }
  onReady: () => void
  viewabilityConfigCallbackPairs: { onViewableItemsChanged: (rows: object) => void }[]
}

const mockScrolls: unknown[][] = []
let mockChat: Props

jest.mock('@kesha-antonov/react-native-chat', () => ({
  ...jest.requireActual<typeof ChatLibrary>('@kesha-antonov/react-native-chat'),
  Chat: (props: Props) => {
    const { useImperativeHandle } = require('react')
    mockChat = props
    useImperativeHandle(props.chatRef, () => ({
      scrollToMessage: (...asked: unknown[]) => mockScrolls.push(asked),
    }))
    return null
  },
}))

const PATH = '/channels/channel-1/messages'
const history = {
  status: 200,
  body: {
    messages: ['old', 'mid', 'new'].map((id, minute) =>
      message({ id, sentAt: `2026-12-01T10:0${minute}:00.000Z` }),
    ),
    authors: [],
  },
}

/** The message the library's list opens at: the row it was given, or its newest. */
const opensAt = () => {
  const listProps = mockChat.listProps as unknown as ListProps
  // The library draws the newest message last, and takes them newest first.
  const rows = [...(mockChat.messages ?? [])].reverse()
  const row = listProps.initialScrollAtEnd === false ? listProps.initialScrollIndex : undefined
  return rows[row?.index ?? rows.length - 1]
}
/** The list draws at the message it opens at, reports it, and is ready. */
const draw = () =>
  act(async () => {
    const listProps = mockChat.listProps as unknown as ListProps
    for (const { onViewableItemsChanged } of listProps.viewabilityConfigCallbackPairs) {
      onViewableItemsChanged({ viewableItems: [{ item: opensAt() }], changed: [] })
    }
    listProps.onReady()
  })
const open = (query: string) =>
  renderRouter(
    { 'channels/[channelId]': ChannelScreen },
    { initialUrl: `/channels/channel-1${query}` },
  )
const loaded = () => waitFor(() => expect(mockChat.messages).toHaveLength(3))
const marked = () =>
  serverRequests.filter(({ route }) => route.endsWith('/read')).map(({ body }) => body)

beforeEach(async () => {
  mockScrolls.length = 0
  AppState.currentState = 'active'
  installChannelSocket()
  await signIn()
  answerServer('GET', PATH, history)
})

test('the list opens at the message, and nothing newer is marked read', async () => {
  await open('?messageId=old')
  await loaded()
  expect(opensAt()?._id).toBe('old')

  await draw()

  expect(marked()).toEqual([{ messageId: 'old' }])
})

test('the message is highlighted once the list is ready, and only once', async () => {
  await open('?messageId=old')
  await loaded()
  expect(mockScrolls).toEqual([])

  await draw()
  await draw()

  expect(mockScrolls).toEqual([['old', expect.objectContaining({ isHighlighted: true })]])
})

test('it waits for the message when the list is ready first', async () => {
  const held = holdServer('GET', PATH)
  await open('?messageId=old')
  await waitFor(() => expect(held.count).toBeGreaterThan(0))
  await act(async () => (mockChat.listProps as unknown as ListProps).onReady())
  expect(mockScrolls).toEqual([])

  await held.answer(held.count - 1, history)
  await loaded()

  expect(mockScrolls).toHaveLength(1)
})

test('someone who left before the message loaded still comes back to it', async () => {
  const { router, Stack } = require('expo-router')
  const held = holdServer('GET', PATH)
  // With no layout the router drops the first screen as the second opens.
  await renderRouter(
    { _layout: () => <Stack />, 'channels/[channelId]': ChannelScreen, other: () => null },
    { initialUrl: '/channels/channel-1?messageId=old' },
  )
  await waitFor(() => expect(held.count).toBeGreaterThan(0))

  await act(async () => router.push('/other'))
  answerServer('GET', PATH, history)
  await act(async () => router.back())
  await loaded()

  expect(opensAt()?._id).toBe('old')
})

test('a later tap on another message of the open channel moves to that one', async () => {
  const { router } = require('expo-router')
  await open('?messageId=old')
  await loaded()
  await draw()

  await act(async () => router.setParams({ messageId: 'mid' }))

  expect(mockScrolls.map(([id]) => id)).toEqual(['old', 'mid'])
})

test.each([
  ['the newest', '?messageId=new'],
  ['gone', '?messageId=gone'],
  ['not named', ''],
])('it opens at the newest message when the one to open at is %s', async (_why, query) => {
  await open(query)
  await loaded()
  // Opened at its end, the list also follows the messages that arrive.
  expect((mockChat.listProps as unknown as ListProps).initialScrollAtEnd).not.toBe(false)

  await draw()

  expect(marked()).toEqual([{ messageId: 'new' }])
  expect(screen.queryByText('This channel is not available')).toBeNull()
})
