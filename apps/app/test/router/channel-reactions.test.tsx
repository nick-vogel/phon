import type { ChannelHistory, ChannelList, ChannelPeople, Member, Message } from '@phon/api-types'
import { render } from '@testing-library/react-native'
import { fireEvent, screen, within } from 'expo-router/testing-library'
import { StyleSheet } from 'react-native'
import { saveSession } from '../../src/api/session'
import { toChatMessages } from '../../src/channel-messages'
import { reactionsDisplay } from '../../src/chat-reactions'
import { markUrgentSetupSeen } from '../../src/urgent-setup'
import { installChannelSocket } from './channel-socket'
import { layOutChat } from './chat-layout'
import { answerServer } from './fakes'
import { startApp } from './start-app'

// What these tests cannot observe, and the Simulator walk that covers them: see `startApp` and
// `chat-layout.ts`. Nor can they measure layout, so pill-row alignment and wrapping, emoji and
// count sizing at the largest accessibility text size, the pressed colour a finger sees, the
// reactors sheet's look and placement, long-press timing, the Android back gesture, VoiceOver and
// TalkBack reading the pills or listing the pill's action in their own menus, and VoiceOver's
// escape gesture are for the Simulator walk. They observe the accessibility tree and Modal props.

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

const ADMIN: Member = {
  personId: 'person-9',
  name: 'Ida Admin',
  role: 'admin',
  canCreate: [],
  canAssignRoles: true,
  canReadOversight: true,
  canMarkUrgent: true,
  canManageBirthdates: false,
  canModerate: true,
}

const CHANNELS: ChannelList = {
  channels: [{ id: 'channel-1', name: 'Welcome', kind: 'open', canPost: true }],
}

const OVERSIGHT_CHANNELS: ChannelList = {
  channels: [{ id: 'channel-1', name: 'Elders', kind: 'private', canPost: false, oversight: true }],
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

const PEOPLE: ChannelPeople = {
  people: [
    { personId: 'person-2', name: 'Bea Example' },
    { personId: 'person-3', name: 'Cal Example' },
  ],
}

// phon#14: Phon's own pills under the bubble, in place of the chat library's.
test("a message's reactions show as pills under it, and a tap on one adds or takes back the member's reaction", async () => {
  const history: ChannelHistory = {
    messages: [
      {
        ...message('message-1', 'person-2', 'Who is bringing the coffee?', 1),
        reactions: [
          { emoji: '👍', personIds: ['person-2', 'person-1'] },
          { emoji: '❤️', personIds: ['person-3'] },
        ],
      },
      {
        ...message('message-2', 'person-1', 'I will', 2),
        reactions: [{ emoji: '😂', personIds: ['person-2'] }],
      },
    ],
    authors: [{ personId: 'person-2', name: 'Bea Example', avatar: null }],
  }
  const socket = installChannelSocket()
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  answerServer('GET', '/channels/channel-1/messages', { status: 200, body: history })
  answerServer('GET', '/channels/channel-1/people', { status: 200, body: PEOPLE })
  await startApp({ initialUrl: '/' })
  await fireEvent.press(await screen.findByText('Welcome'))
  await screen.findByRole('button', { name: 'Send' })
  await layOutChat()
  expect(screen.getByText('I will')).toBeTruthy()

  const mine = screen.getByRole('button', { name: '👍, 2 people, including you' })
  const heart = screen.getByRole('button', { name: '❤️, 1 person' })
  const laugh = screen.getByRole('button', { name: '😂, 1 person' })
  expect(mine).toBeSelected()
  expect(heart).not.toBeSelected()
  expect(laugh).not.toBeSelected()
  for (const [pill, emoji, count] of [
    [mine, '👍', '2'],
    [heart, '❤️', '1'],
    [laugh, '😂', '1'],
  ] as const) {
    expect(within(pill).getByText(emoji)).toBeTruthy()
    expect(within(pill).getByText(count)).toBeTruthy()
    for (const initials of ['AE', 'BE', 'CE']) expect(within(pill).queryByText(initials)).toBeNull()
  }

  await fireEvent.press(heart)
  expect(socket.sent).toEqual([{ type: 'react', messageId: 'message-1', emoji: '❤️' }])
  await socket.deliver({
    type: 'reactions',
    messageId: 'message-1',
    reactions: [
      { emoji: '👍', personIds: ['person-2', 'person-1'] },
      { emoji: '❤️', personIds: ['person-3', 'person-1'] },
    ],
  })
  expect(screen.getByRole('button', { name: '❤️, 2 people, including you' })).toBeSelected()

  await fireEvent.press(screen.getByRole('button', { name: '👍, 2 people, including you' }))
  expect(socket.sent.at(-1)).toEqual({ type: 'unreact', messageId: 'message-1', emoji: '👍' })

  await socket.drop()
  const sentBefore = socket.sent.length
  await fireEvent.press(screen.getByRole('button', { name: '😂, 1 person' }))
  expect(await screen.findByText('Not connected. The reaction was not sent.')).toBeTruthy()
  expect(socket.sent).toHaveLength(sentBefore)
})

// phon#14: under oversight the pills show, and a tap on one reacts with nothing.
test('an admin reading by oversight sees the pills, and a tap on one sends nothing', async () => {
  const history: ChannelHistory = {
    messages: [
      {
        ...message('message-1', 'person-2', 'Meeting moved to Thursday', 1),
        reactions: [
          { emoji: '👍', personIds: ['person-2', 'person-3'] },
          { emoji: '🙏', personIds: ['person-3'] },
        ],
      },
    ],
    authors: [{ personId: 'person-2', name: 'Bea Example', avatar: null }],
  }
  const socket = installChannelSocket()
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: ADMIN })
  answerServer('GET', '/channels', { status: 200, body: OVERSIGHT_CHANNELS })
  answerServer('GET', '/channels/channel-1/messages', { status: 200, body: history })
  answerServer('GET', '/channels/channel-1/people', {
    status: 200,
    body: { people: [{ personId: 'person-2', name: 'Bea Example' }] },
  })
  await startApp({ initialUrl: '/' })
  await fireEvent.press(await screen.findByText('Elders'))
  await screen.findByText(/You read this channel as an admin/)
  await layOutChat()
  expect(screen.getByText('Meeting moved to Thursday')).toBeTruthy()

  const thumbs = screen.getByRole('button', { name: '👍, 2 people' })
  const pray = screen.getByRole('button', { name: '🙏, 1 person' })
  for (const pill of [thumbs, pray]) {
    expect(pill).toBeDisabled()
    await fireEvent.press(pill)
  }

  expect(socket.sent).toEqual([])
})

// phon#16: a long press on a pill, or the screen-reader action on it, lists who reacted.
test('a long press on a reaction pill, or its screen-reader action, opens a sheet listing who reacted', async () => {
  const history: ChannelHistory = {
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
  const sheet = () => screen.getByLabelText('Who reacted')
  const sheetModal = () => {
    for (let at = sheet().parent; at !== null; at = at.parent) {
      if (at.type === 'Modal') return at
    }
    throw new Error('The who-reacted sheet is not in a Modal')
  }
  const expectSections = () => {
    const shown = within(sheet())
    expect(shown.getByRole('header', { name: '👍, 2 people' })).toBeTruthy()
    expect(shown.getByRole('header', { name: '❤️, 1 person' })).toBeTruthy()
  }

  const socket = installChannelSocket()
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  answerServer('GET', '/channels/channel-1/messages', { status: 200, body: history })
  answerServer('GET', '/channels/channel-1/people', { status: 200, body: PEOPLE })
  await startApp({ initialUrl: '/' })
  await fireEvent.press(await screen.findByText('Welcome'))
  await screen.findByRole('button', { name: 'Send' })
  await layOutChat()
  expect(screen.getByText('Who is bringing the coffee?')).toBeTruthy()
  expect(screen.queryByLabelText('Who reacted')).toBeNull()

  await fireEvent(screen.getByRole('button', { name: '👍, 2 people, including you' }), 'longPress')
  expectSections()
  const shown = within(sheet())
  expect(shown.getByText('Bea Example')).toBeTruthy()
  expect(shown.getByText('Ada Example')).toBeTruthy()
  expect(shown.getByText('Former member')).toBeTruthy()
  expect(shown.queryByText('Cal Example')).toBeNull()
  expect(socket.sent).toEqual([])

  await fireEvent.press(screen.getByRole('button', { name: 'Close', includeHiddenElements: true }))
  expect(screen.queryByLabelText('Who reacted')).toBeNull()

  const heart = screen.getByRole('button', { name: '❤️, 1 person' })
  expect(heart.props.accessibilityActions).toEqual([
    { name: 'showReactors', label: 'Show who reacted' },
  ])
  await fireEvent(heart, 'accessibilityAction', { nativeEvent: { actionName: 'showReactors' } })
  expectSections()
  expect(within(sheet()).getByText('Former member')).toBeTruthy()
  expect(socket.sent).toEqual([])

  await fireEvent(sheetModal(), 'requestClose')
  expect(screen.queryByLabelText('Who reacted')).toBeNull()
  await fireEvent(screen.getByRole('button', { name: '❤️, 1 person' }), 'longPress')
  expect(sheet()).toBeTruthy()
  await fireEvent(sheet(), 'accessibilityEscape')
  expect(screen.queryByLabelText('Who reacted')).toBeNull()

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

  await fireEvent(screen.getByRole('button', { name: '❤️, 1 person' }), 'longPress')
  expect(sheet()).toBeTruthy()
  await socket.deliver({ type: 'removed', messageId: 'message-1' })
  expect(screen.queryByLabelText('Who reacted')).toBeNull()
})

// phon#25: an admin's screen keeps a deleted message, marked, where a member's takes it out.
test('an open who-reacted sheet closes when its message is marked deleted', async () => {
  const reacted: Message = {
    ...message('message-1', 'person-2', 'Who is bringing the coffee?', 1),
    reactions: [{ emoji: '👍', personIds: ['person-3'] }],
  }
  const history: ChannelHistory = {
    messages: [reacted],
    authors: [{ personId: 'person-2', name: 'Bea Example', avatar: null }],
  }
  const socket = installChannelSocket()
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: ADMIN })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  answerServer('GET', '/channels/channel-1/messages', { status: 200, body: history })
  answerServer('GET', '/channels/channel-1/people', { status: 200, body: PEOPLE })
  await startApp({ initialUrl: '/' })
  await fireEvent.press(await screen.findByText('Welcome'))
  await screen.findByRole('button', { name: 'Send' })
  await layOutChat()
  await fireEvent(screen.getByRole('button', { name: '👍, 1 person' }), 'longPress')
  expect(screen.getByLabelText('Who reacted')).toBeTruthy()

  await socket.deliver({
    type: 'updated',
    message: { ...reacted, deleted: { at: '2026-12-01T09:05:00.000Z', by: 'person-2' } },
  })

  expect(screen.getByText('Deleted', { includeHiddenElements: true })).toBeTruthy()
  expect(screen.queryByLabelText('Who reacted')).toBeNull()
})

// phon#26: where two pills' touch areas overlap, the later pill takes the tap, whichever is nearer.
test("neighbouring reaction pills' touch areas do not overlap, side by side or on wrapped rows", async () => {
  const reacted: Message = {
    ...message('message-1', 'person-2', 'Who is bringing the coffee?', 1),
    reactions: [
      { emoji: '👍', personIds: ['person-2'] },
      { emoji: '❤️', personIds: ['person-3'] },
    ],
  }
  const [shown] = toChatMessages([reacted], MEMBER)
  if (shown === undefined) throw new Error('No chat message was made')
  const Reactions = reactionsDisplay({ readOnly: false, onShowReactors: () => {} })
  await render(
    <Reactions
      message={shown}
      reactions={shown.reactions ?? []}
      currentUserId={MEMBER.personId}
      position="left"
    />,
  )
  const first = screen.getByRole('button', { name: '👍, 1 person' })
  const second = screen.getByRole('button', { name: '❤️, 1 person' })
  const row = first.parent
  expect(second.parent).toBe(row)
  const { gap = 0, columnGap = gap, rowGap = gap } = StyleSheet.flatten(row?.props.style)
  const reach = (pill: typeof first, side: 'top' | 'right' | 'bottom' | 'left'): number => {
    const { hitSlop } = pill.props
    return typeof hitSlop === 'number' ? hitSlop : (hitSlop?.[side] ?? 0)
  }

  const overlap = {
    sideBySide: Math.max(0, reach(first, 'right') + reach(second, 'left') - columnGap),
    wrappedRows: Math.max(0, reach(first, 'bottom') + reach(second, 'top') - rowGap),
  }
  expect(overlap).toEqual({ sideBySide: 0, wrappedRows: 0 })
})

// phon#34: the avatar was raised above the time line only, so it sat beside the pills. Jest lays
// nothing out, so this reports the pill row's height as a phone does and reads how far the avatar
// is raised. That it then lines up with the bubble is for the Simulator walk.
test('the avatar beside a message is raised above its reaction pills, however many rows they take', async () => {
  const history: ChannelHistory = {
    messages: [
      message('message-1', 'person-3', 'No reactions here', 1),
      {
        ...message('message-2', 'person-2', 'Who is bringing the coffee?', 2),
        reactions: [{ emoji: '👍', personIds: ['person-3'] }],
      },
    ],
    authors: [
      { personId: 'person-2', name: 'Bea Example', avatar: null },
      { personId: 'person-3', name: 'Cal Example', avatar: null },
    ],
  }
  installChannelSocket()
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  answerServer('GET', '/channels/channel-1/messages', { status: 200, body: history })
  answerServer('GET', '/channels/channel-1/people', { status: 200, body: PEOPLE })
  await startApp({ initialUrl: '/' })
  await fireEvent.press(await screen.findByText('Welcome'))
  await screen.findByRole('button', { name: 'Send' })
  await layOutChat()

  const pillRow = screen.getByRole('button', { name: '👍, 1 person' }).parent
  if (pillRow === null) throw new Error('The pill is in no row')
  for (const height of [32, 64]) {
    await fireEvent(pillRow, 'layout', {
      nativeEvent: { layout: { x: 0, y: 0, width: 340, height } },
    })
    expect(avatarRaisedBy('BE') - avatarRaisedBy('CE')).toBe(height)
  }
})

/** How far above the bottom of its row the avatar with these initials is raised, in points. */
function avatarRaisedBy(initials: string): number {
  let view = screen.getByText(initials, { includeHiddenElements: true }).parent
  for (; view !== null; view = view.parent) {
    const { bottom, marginBottom } = StyleSheet.flatten(view.props.style) ?? {}
    const raised = bottom ?? marginBottom
    if (typeof raised === 'number') return raised
  }
  throw new Error(`The avatar ${initials} is raised by nothing`)
}
