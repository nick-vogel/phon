import type * as ChatLibrary from '@kesha-antonov/react-native-chat'
import { act, renderRouter, screen, waitFor } from 'expo-router/testing-library'
import ChannelScreen from '../../app/channels/[channelId]'
import { message } from '../fixtures'
import { installChannelSocket } from './channel-socket'
import { answerServer, holdServer } from './fakes'
import { signIn } from './signed-in'

// The message a tapped notification opens the channel at, with a stand-in for the chat library that
// draws nothing and records what the screen asks of it. What these tests cannot observe: the
// library's list moving, which an iPhone and an Android phone show.

const mockScrolls: unknown[][] = []
let mockChat: ChatLibrary.ChatProps<ChatLibrary.IMessage>

jest.mock('@kesha-antonov/react-native-chat', () => ({
  ...jest.requireActual<typeof ChatLibrary>('@kesha-antonov/react-native-chat'),
  Chat: (props: ChatLibrary.ChatProps<ChatLibrary.IMessage>) => {
    const { useImperativeHandle } = require('react')
    mockChat = props
    useImperativeHandle(props.chatRef, () => ({
      scrollToMessage: (...asked: unknown[]) => mockScrolls.push(asked),
    }))
    return null
  },
}))

const PATH = '/channels/channel-1/messages'
const history = (...ids: string[]) => ({
  status: 200,
  body: { messages: ids.map((id) => message({ id })), authors: [] },
})
/** The list draws its rows, and says which are on screen. */
const drawRows = () =>
  act(async () => {
    const listProps = mockChat.listProps as { onViewableItemsChanged: (rows: object) => void }
    listProps.onViewableItemsChanged({ viewableItems: [], changed: [] })
  })
const open = (query: string) =>
  renderRouter(
    { 'channels/[channelId]': ChannelScreen },
    { initialUrl: `/channels/channel-1${query}` },
  )
const loaded = (count: number) => waitFor(() => expect(mockChat.messages).toHaveLength(count))

beforeEach(async () => {
  mockScrolls.length = 0
  installChannelSocket()
  await signIn()
  answerServer('GET', PATH, history('message-1', 'message-2'))
})

test('the channel opens at the message once the list has drawn, and only once', async () => {
  await open('?messageId=message-1')
  await loaded(2)
  expect(mockScrolls).toEqual([])

  await drawRows()
  await drawRows()

  expect(mockScrolls).toEqual([['message-1', expect.objectContaining({ isHighlighted: true })]])
})

test('it waits for the message when the list draws first', async () => {
  const held = holdServer('GET', PATH)
  await open('?messageId=message-1')
  await waitFor(() => expect(held.count).toBeGreaterThan(0))
  await drawRows()
  expect(mockScrolls).toEqual([])

  await held.answer(held.count - 1, history('message-1', 'message-2'))
  await loaded(2)

  expect(mockScrolls).toHaveLength(1)
})

test('a later tap on another message of the open channel moves to that one', async () => {
  const { router } = require('expo-router')
  await open('?messageId=message-1')
  await loaded(2)
  await drawRows()

  await act(async () => router.setParams({ messageId: 'message-2' }))

  expect(mockScrolls.map(([id]) => id)).toEqual(['message-1', 'message-2'])
})

test.each([
  ['is gone', '?messageId=message-9'],
  ['was not named', ''],
])('it stays at the newest message when the one to open at %s', async (_why, query) => {
  await open(query)
  await loaded(2)
  await drawRows()

  expect(mockScrolls).toEqual([])
  expect(screen.queryByText('This channel is not available')).toBeNull()
})
