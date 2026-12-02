import type { ChannelHistory, ChannelList, ChannelPeople, Member, Message } from '@phon/api-types'
import { fireEvent, screen, within } from 'expo-router/testing-library'
import { installChannelSocket } from './channel-socket'
import { layOutChat } from './chat-layout'
import { answerServer, storeSession } from './fakes'
import { startApp } from './start-app'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`. Nor can
// it see the sheet's look and where it sits over the chat, the long-press timing a finger feels,
// the back gesture on an Android phone, or VoiceOver's and TalkBack's own menus listing the
// pill's action and VoiceOver's escape gesture. It reaches each of those through the props the
// accessibility tree and the Modal hand the platform.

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

function message(id: string, authorId: string, body: string, minute: number): Message {
  return {
    id,
    churchId: 'church-1',
    channelId: 'channel-1',
    authorId,
    body,
    sentAt: `2026-12-01T09:0${minute}:00.000Z`,
    mentions: [],
    image: null,
    reactions: [],
  }
}

// Someone else's message, with the member and its author under 👍, and under ❤️ a person neither
// the people list nor the history's authors name, who has left the church.
const HISTORY: ChannelHistory = {
  messages: [
    {
      ...message('message-1', 'person-2', 'Who is bringing the coffee?', 1),
      reactions: [
        { emoji: '👍', personIds: ['person-2', 'person-1'] },
        { emoji: '❤️', personIds: ['person-4'] },
      ],
    },
  ],
  authors: [{ personId: 'person-2', name: 'Bea Example', avatar: null }],
}

const PEOPLE: ChannelPeople = {
  people: [
    { personId: 'person-2', name: 'Bea Example' },
    { personId: 'person-3', name: 'Cal Example' },
  ],
}

/** The open who-reacted sheet, found by its title. */
function sheet() {
  return screen.getByLabelText('Who reacted')
}

/**
 * The Modal the open sheet is drawn in, which hears Android's back as a request to close. A
 * screen reader never reaches it, so it is found by walking up from the sheet.
 */
function sheetModal() {
  for (let at = sheet().parent; at !== null; at = at.parent) {
    if (at.type === 'Modal') return at
  }
  throw new Error('The who-reacted sheet is not in a Modal')
}

/** Whether the open sheet heads a section with each emoji and its count, as a screen reader reads it. */
function expectSections() {
  const shown = within(sheet())
  expect(shown.getByRole('header', { name: '👍, 2 people' })).toBeTruthy()
  expect(shown.getByRole('header', { name: '❤️, 1 person' })).toBeTruthy()
}

// phon#16: a long press on a pill, or the screen-reader action on it, lists who reacted.
test('a long press on a reaction pill, or its screen-reader action, opens a sheet listing who reacted', async () => {
  const socket = installChannelSocket()
  storeSession('test-session')
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  answerServer('GET', '/channels/channel-1/messages', { status: 200, body: HISTORY })
  answerServer('GET', '/channels/channel-1/people', { status: 200, body: PEOPLE })
  await startApp({ initialUrl: '/' })
  await fireEvent.press(await screen.findByRole('button', { name: 'Done' }))
  await fireEvent.press(await screen.findByText('Welcome'))
  await screen.findByRole('button', { name: 'Send' })
  await layOutChat()
  expect(screen.getByText('Who is bringing the coffee?')).toBeTruthy()
  expect(screen.queryByLabelText('Who reacted')).toBeNull()

  // A long press on a pill opens the sheet: every emoji on the message, each with its names, the
  // member by their own name and the person nobody names as "Former member". It reacts to nothing.
  await fireEvent(screen.getByRole('button', { name: '👍, 2 people, including you' }), 'longPress')
  expectSections()
  const shown = within(sheet())
  expect(shown.getByText('Bea Example')).toBeTruthy()
  expect(shown.getByText('Ada Example')).toBeTruthy()
  expect(shown.getByText('Former member')).toBeTruthy()
  expect(shown.queryByText('Cal Example')).toBeNull()
  expect(socket.sent).toEqual([])

  // A tap outside the sheet closes it. A screen reader confined to the sheet does not reach the
  // backdrop: VoiceOver's escape gesture closes it instead, as the last step shows.
  await fireEvent.press(screen.getByRole('button', { name: 'Close', includeHiddenElements: true }))
  expect(screen.queryByLabelText('Who reacted')).toBeNull()

  // Each pill offers a screen reader an action that opens the same sheet.
  const heart = screen.getByRole('button', { name: '❤️, 1 person' })
  expect(heart.props.accessibilityActions).toEqual([
    { name: 'showReactors', label: 'Show who reacted' },
  ])
  await fireEvent(heart, 'accessibilityAction', { nativeEvent: { actionName: 'showReactors' } })
  expectSections()
  expect(within(sheet()).getByText('Former member')).toBeTruthy()
  expect(socket.sent).toEqual([])

  // The platform's back gesture closes it: Android's back, which the Modal hears as a request to
  // close, and VoiceOver's escape on iOS.
  await fireEvent(sheetModal(), 'requestClose')
  expect(screen.queryByLabelText('Who reacted')).toBeNull()
  await fireEvent(screen.getByRole('button', { name: '❤️, 1 person' }), 'longPress')
  expect(sheet()).toBeTruthy()
  await fireEvent(sheet(), 'accessibilityEscape')
  expect(screen.queryByLabelText('Who reacted')).toBeNull()

  // The open sheet closes when the message's last reaction is taken back, and stays closed when
  // someone reacts to that message again: only a long press opens it.
  await fireEvent(screen.getByRole('button', { name: '❤️, 1 person' }), 'longPress')
  expect(sheet()).toBeTruthy()
  await socket.deliver({ type: 'reactions', messageId: 'message-1', reactions: [] })
  expect(screen.queryByLabelText('Who reacted')).toBeNull()
  await socket.deliver({
    type: 'reactions',
    messageId: 'message-1',
    reactions: [{ emoji: '❤️', personIds: ['person-3'] }],
  })
  expect(screen.getByRole('button', { name: '❤️, 1 person' })).toBeTruthy()
  expect(screen.queryByLabelText('Who reacted')).toBeNull()
})
