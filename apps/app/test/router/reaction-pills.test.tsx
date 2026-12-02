import type { ChannelHistory, ChannelList, ChannelPeople, Member, Message } from '@phon/api-types'
import { fireEvent, screen, within } from 'expo-router/testing-library'
import { installChannelSocket } from './channel-socket'
import { layOutChat } from './chat-layout'
import { answerServer, storeSession } from './fakes'
import { startApp } from './start-app'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`. Nor can
// it measure layout, so whether the pill row lines up with its bubble's side and wraps onto more
// rows, whether the emoji and count keep their size at the largest accessibility text size, and
// the pressed colour a finger sees are for the Simulator walk, as is VoiceOver and TalkBack
// reading the pills aloud. It sees each pill as the accessibility tree reports it to them.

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

// Someone else's message, with two emoji, the member under one of them; and the member's own,
// with one reaction from someone else.
const HISTORY: ChannelHistory = {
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

const PEOPLE: ChannelPeople = {
  people: [
    { personId: 'person-2', name: 'Bea Example' },
    { personId: 'person-3', name: 'Cal Example' },
  ],
}

// phon#14: Phon's own pills under the bubble, in place of the chat library's.
test("a message's reactions show as pills under it, and a tap on one adds or takes back the member's reaction", async () => {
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
  // The history loads once the socket opens, and the rows draw once the chat is laid out.
  await layOutChat()
  expect(screen.getByText('I will')).toBeTruthy()

  // One pill per emoji, with the count of people, and the member's own marked as theirs.
  const mine = screen.getByRole('button', { name: '👍, 2 people, including you' })
  const heart = screen.getByRole('button', { name: '❤️, 1 person' })
  const laugh = screen.getByRole('button', { name: '😂, 1 person' })
  expect(mine).toBeSelected()
  expect(heart).not.toBeSelected()
  expect(laugh).not.toBeSelected()
  // Each pill draws its emoji and the count, never who reacted: no reactor's initials.
  for (const [pill, emoji, count] of [
    [mine, '👍', '2'],
    [heart, '❤️', '1'],
    [laugh, '😂', '1'],
  ] as const) {
    expect(within(pill).getByText(emoji)).toBeTruthy()
    expect(within(pill).getByText(count)).toBeTruthy()
    for (const initials of ['AE', 'BE', 'CE']) expect(within(pill).queryByText(initials)).toBeNull()
  }

  // A tap on another person's pill adds the member's reaction; the server's answer marks it theirs.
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

  // A tap on the member's own pill takes the reaction back.
  await fireEvent.press(screen.getByRole('button', { name: '👍, 2 people, including you' }))
  expect(socket.sent.at(-1)).toEqual({ type: 'unreact', messageId: 'message-1', emoji: '👍' })

  // With the connection lost, a tap sends nothing and says so.
  await socket.drop()
  const sentBefore = socket.sent.length
  await fireEvent.press(screen.getByRole('button', { name: '😂, 1 person' }))
  expect(await screen.findByText('Not connected. The reaction was not sent.')).toBeTruthy()
  expect(socket.sent).toHaveLength(sentBefore)
})
