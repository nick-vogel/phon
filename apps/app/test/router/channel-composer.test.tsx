import {
  type ChannelPeople,
  type Flags,
  type Gif,
  type GifSearchResults,
  MAX_MESSAGE_LENGTH,
} from '@phon/api-types'
import { act, fireEvent, screen, testRouter, waitFor } from 'expo-router/testing-library'
import { AccessibilityInfo } from 'react-native'
import { tapSend } from './bubble-gestures'
import { installChannelSocket } from './channel-socket'
import { layOutChat } from './chat-layout'
import { answerServer, holdServer, openLink, serverRequests } from './fakes'
import { CHANNELS, MEMBER, signIn } from './signed-in'
import { startApp } from './start-app'

// What these tests cannot observe, and the Simulator walk that covers them: see `startApp`. Nor
// can they measure layout, so whether the composer field stays centred as the person types and
// whether a tap on the disabled Send circle reaches nothing on a phone are for the Simulator walk
// too. They observe the button's state as the accessibility tree reports it to VoiceOver and
// TalkBack.

beforeEach(() => {
  installChannelSocket().hold()
})

async function openChannel(
  flags?: Flags,
  people?: ChannelPeople,
  { member = MEMBER, channels = CHANNELS } = {},
) {
  await signIn({ me: { ...member, flags }, channels, people })
  await startApp({ initialUrl: '/' })
  await fireEvent.press(await screen.findByText('Welcome'))
  await screen.findByRole('button', { name: 'Send' })
}

// phon#5: always visible, disabled with nothing to send, enabled with text.
test('the Send button stays on the screen, disabled until the field holds text to send', async () => {
  await openChannel()

  const send = screen.getByRole('button', { name: 'Send' })
  expect(send).toBeDisabled()

  const field = screen.getByPlaceholderText('Type a message...')
  await fireEvent.changeText(field, 'Hello')
  expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()

  await fireEvent.changeText(field, '   ')
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
})

// phon#49: the server sends each flag on `GET /me`, and a missing flag is off.
test.each([
  ['the server sends no flags', undefined],
  ['the server sends flags without ops_gif_search', {}],
  ['the server sends ops_gif_search off', { ops_gif_search: false }],
])('the composer has no GIF control when %s', async (_label, flags) => {
  await openChannel(flags)

  expect(screen.queryByRole('button', { name: 'Add a GIF' })).toBeNull()
})

// phon#49: the flag can go off while the app holds a `GET /me` that says on.
test('a search that answers turned-off closes the GIF keyboard and removes its control', async () => {
  await openChannel({ ops_gif_search: true })
  answerServer('GET', '/gifs', { status: 503, body: { problem: 'turned-off' } })

  await fireEvent.press(screen.getByRole('button', { name: 'Add a GIF' }))
  await fireEvent.changeText(await screen.findByPlaceholderText('Search KLIPY'), 'wave')

  await waitFor(() => expect(screen.queryByPlaceholderText('Search KLIPY')).toBeNull())
  expect(screen.queryByRole('button', { name: 'Add a GIF' })).toBeNull()
})

test('a search that answers 503 with no turned-off problem shows the error and keeps the GIF control', async () => {
  await openChannel({ ops_gif_search: true })
  answerServer('GET', '/gifs', { status: 503 })

  await fireEvent.press(screen.getByRole('button', { name: 'Add a GIF' }))
  await fireEvent.changeText(await screen.findByPlaceholderText('Search KLIPY'), 'wave')

  expect(await screen.findByText('GIFs could not be loaded. Try again.')).toBeOnTheScreen()
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.getByRole('button', { name: 'Add a GIF' })).toBeOnTheScreen()
})

// phon#130: the GIF keyboard shows trending GIFs while its field is empty.
describe('the trending GIFs', () => {
  const gif = (id: string): Gif => {
    const file = { url: `https://static.klipy.com/ii/${id}/sm.gif`, width: 220, height: 220 }
    return { id, title: `A ${id} GIF`, preview: file, send: file }
  }
  const page = (ids: string[], more: Partial<GifSearchResults> = {}) => ({
    status: 200,
    body: { gifs: ids.map(gif), page: 1, hasNext: false, ...more } satisfies GifSearchResults,
  })
  /** The GIFs the sheet shows, in order, by what VoiceOver reads. */
  const shown = () =>
    screen.queryAllByRole('imagebutton').map((button) => button.props.accessibilityLabel)
  const openGifs = async () => {
    await fireEvent.press(screen.getByRole('button', { name: 'Add a GIF' }))
    return screen.findByPlaceholderText('Search KLIPY')
  }

  /** What the app's latest request to a route asked for. */
  const asked = (route: string) => serverRequests.findLast((sent) => sent.route === route)?.search

  test('show before the member types, a page at a time, and again once the field is cleared', async () => {
    await openChannel({ ops_gif_search: true })
    answerServer('GET', '/gifs/trending', page(['wave', 'clap'], { hasNext: true }))
    answerServer('GET', '/gifs', page(['cheer']))

    const field = await openGifs()
    await waitFor(() => expect(shown()).toEqual(['A wave GIF', 'A clap GIF']))

    answerServer('GET', '/gifs/trending', page(['bow'], { page: 2 }))
    await fireEvent(screen.getByRole('imagebutton', { name: 'A wave GIF' }), 'onEndReached')
    await waitFor(() => expect(shown()).toEqual(['A wave GIF', 'A clap GIF', 'A bow GIF']))
    expect(asked('GET /gifs/trending')).toBe('?page=2')

    await fireEvent.changeText(field, 'cheer')
    await waitFor(() => expect(shown()).toEqual(['A cheer GIF']))
    expect(asked('GET /gifs')).toBe('?q=cheer&page=1')

    answerServer('GET', '/gifs/trending', page(['wave']))
    await fireEvent.changeText(field, '')
    expect(shown()).toEqual([])
    await waitFor(() => expect(shown()).toEqual(['A wave GIF']))
  })

  test('never replace the results of a search when they come late', async () => {
    await openChannel({ ops_gif_search: true })
    const trending = holdServer('GET', '/gifs/trending')
    answerServer('GET', '/gifs', page(['cheer']))

    const field = await openGifs()
    await waitFor(() => expect(trending.count).toBe(1))
    await fireEvent.changeText(field, 'cheer')
    await waitFor(() => expect(shown()).toEqual(['A cheer GIF']))
    await trending.answer(0, page(['wave']))

    expect(shown()).toEqual(['A cheer GIF'])
  })

  test('are left out, with no error, on a server that does not know them, and a search still works', async () => {
    await openChannel({ ops_gif_search: true })
    const trending = holdServer('GET', '/gifs/trending')
    answerServer('GET', '/gifs', page(['cheer']))

    const field = await openGifs()
    await waitFor(() => expect(trending.count).toBe(1))
    await trending.answer(0, { status: 404 })
    expect(screen.queryByText('GIFs could not be loaded. Try again.')).toBeNull()
    expect(screen.queryByText('No GIFs found')).toBeNull()

    await fireEvent.changeText(field, 'cheer')
    await waitFor(() => expect(shown()).toEqual(['A cheer GIF']))
  })

  test('that answer turned-off close the GIF keyboard and remove its control', async () => {
    await openChannel({ ops_gif_search: true })
    answerServer('GET', '/gifs/trending', { status: 503, body: { problem: 'turned-off' } })

    await openGifs()

    await waitFor(() => expect(screen.queryByPlaceholderText('Search KLIPY')).toBeNull())
    expect(screen.queryByRole('button', { name: 'Add a GIF' })).toBeNull()
  })

  // phon#220: the wait is for typing, and opening the sheet is not typing.
  // `renderRouter` fakes the clock, so a test can say how long a request waits.
  describe('on the fake clock', () => {
    const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms))

    test('are asked for once and without a wait each time the sheet opens', async () => {
      await openChannel({ ops_gif_search: true })
      const trending = holdServer('GET', '/gifs/trending')

      await openGifs()
      await wait(0)
      expect(trending.count).toBe(1)
      await wait(1000)
      expect(trending.count).toBe(1)

      await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }))
      await openGifs()
      await wait(0)
      expect(trending.count).toBe(2)
      await wait(1000)
      expect(trending.count).toBe(2)
    })

    test('wait 300 ms once the field is cleared, as a search does after typing', async () => {
      await openChannel({ ops_gif_search: true })
      const trending = holdServer('GET', '/gifs/trending')
      const search = holdServer('GET', '/gifs')
      const field = await openGifs()
      await wait(0)
      expect(trending.count).toBe(1)

      await fireEvent.changeText(field, 'cheer')
      await wait(299)
      expect(search.count).toBe(0)
      await wait(1)
      expect(search.count).toBe(1)

      await fireEvent.changeText(field, '')
      await wait(299)
      expect(trending.count).toBe(1)
      await wait(1)
      expect(trending.count).toBe(2)
    })
  })
})

// phon#119: the @mention list over a full name typed by hand.
describe('the @mention list', () => {
  const NAMED: ChannelPeople = {
    people: [
      { personId: 'person-1', name: 'Ada Example' },
      { personId: 'person-2', name: 'Bea Example' },
      { personId: 'person-3', name: 'Bea Stone' },
      { personId: 'person-4', name: 'Cy Park' },
      { personId: 'person-5', name: 'Cy Parker' },
      { personId: 'person-6', name: 'José Núñez' },
      { personId: 'person-7', name: 'Sam' },
      { personId: 'person-8', name: 'Sam Reed' },
    ],
  }
  const field = () => screen.getByPlaceholderText('Type a message...')
  const type = async (text: string) => {
    await fireEvent.changeText(field(), text)
    await layOutChat()
  }
  const offered = () =>
    screen.queryAllByText(/^@/).map((row) => [row.props.children].flat().join(''))
  const pick = (name: string) => fireEvent.press(screen.getByRole('button', { name: `@${name}` }))

  test('a full name typed by hand can be picked, and the message mentions that person', async () => {
    const socket = installChannelSocket()
    await openChannel(undefined, NAMED)
    await layOutChat()

    await type('Thanks @Bea Sto')
    expect(offered()).toEqual(['@Bea Stone'])
    await pick('Bea Stone')

    expect(field()).toHaveDisplayValue('Thanks @Bea Stone ')
    expect(offered()).toEqual([])
    await tapSend()
    expect(socket.sent).toMatchObject([
      { type: 'send', body: 'Thanks @Bea Stone', mentions: ['person-3'] },
    ])
  })

  test.each([
    ['the space after a first name two people share', '@Bea ', ['@Bea Example', '@Bea Stone']],
    ['a last name after its own space', '@cy park', ['@Cy Park', '@Cy Parker']],
    ['an accent the member typed', '@José Núñ', ['@José Núñez']],
    ['an accent the member left out', '@jose nun', ['@José Núñez']],
  ])('stays open past %s', async (_label, text, names) => {
    await openChannel(undefined, NAMED)
    await layOutChat()

    await type(text)

    expect(offered()).toEqual(names)
  })

  test.each([
    ['ordinary text after a first name', '@Bea can you bring the coffee?'],
    ['ordinary text whose letters are inside a name', '@a s'],
    ['an @ on its own, then text', 'Meet @ s'],
    ['an email address', 'Write to cy@park'],
    ["the member's own name", '@Ada Example'],
  ])('is closed over %s', async (_label, text) => {
    await openChannel(undefined, NAMED)
    await layOutChat()
    await type('@Bea ')
    expect(offered()).toEqual(['@Bea Example', '@Bea Stone'])

    await type(text)

    expect(offered()).toEqual([])
  })

  test('stays closed over the text after a picked name that starts another name', async () => {
    await openChannel(undefined, NAMED)
    await layOutChat()
    await type('@Sam')
    await pick('Sam')

    await type('@Sam re')
    expect(offered()).toEqual([])

    await type('@Sam meet @Sam re')
    expect(offered()).toEqual(['@Sam Reed'])
  })
})

// phon#156: a paste past the limit stays whole in the field, rather than being cut without a word.
test('a message past the limit stays in the field, says so once to a screen reader too, and sends once it is shortened', async () => {
  const announce = AccessibilityInfo.announceForAccessibility as jest.Mock
  const socket = installChannelSocket()
  await openChannel()
  await layOutChat()
  announce.mockClear()
  const field = screen.getByPlaceholderText('Type a message...')
  const longest = 'a'.repeat(MAX_MESSAGE_LENGTH)

  await fireEvent.changeText(field, `${longest}b`)
  await fireEvent.changeText(field, `${longest}bc`)

  expect(field).toHaveDisplayValue(`${longest}bc`)
  expect(screen.getByRole('alert', { name: /too long/ })).toBeOnTheScreen()
  expect(announce.mock.calls).toEqual([[expect.stringContaining('4,000')]])
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  await tapSend()
  expect(socket.sent).toEqual([])
  expect(field).toHaveDisplayValue(`${longest}bc`)

  // The library takes the spaces off the ends as it sends, so they do not count.
  await fireEvent.changeText(field, `${longest} `)

  expect(screen.queryByRole('alert')).toBeNull()
  await tapSend()
  expect(socket.sent).toMatchObject([{ type: 'send', body: longest }])
  expect(field).toHaveDisplayValue('')
})

// phon#158: Alerts opens over the channel screen, which stays mounted and gains focus again on Back.
describe('a message not sent yet', () => {
  const NAMED: ChannelPeople = {
    people: [
      { personId: 'person-1', name: 'Ada Example' },
      { personId: 'person-3', name: 'Bea Stone' },
    ],
  }
  const TEXT = 'Thanks @Bea Stone '
  const field = () => screen.getByPlaceholderText('Type a message...')
  const choices = () => ['Team announcement', 'Urgent'].map((name) => choice(name))
  const choice = (name: string) => screen.getByRole('switch', { name })

  /** Opens the channel as a team leader who may mark a message urgent, and writes `TEXT`. */
  async function writeMessage() {
    const socket = installChannelSocket()
    await openChannel(undefined, NAMED, {
      member: { ...MEMBER, canMarkUrgent: true },
      channels: { channels: CHANNELS.channels.map((channel) => ({ ...channel, leads: true })) },
    })
    await layOutChat()
    await fireEvent.changeText(field(), 'Thanks @Bea')
    await fireEvent.press(screen.getByRole('button', { name: '@Bea Stone' }))
    for (const option of choices()) await fireEvent.press(option)
    expectWritten()
    return socket
  }

  function expectWritten() {
    expect(field()).toHaveDisplayValue(TEXT)
    for (const option of choices()) expect(option).toBeChecked()
  }

  function expectEmpty() {
    expect(field()).toHaveDisplayValue('')
    for (const option of choices()) expect(option).not.toBeChecked()
  }

  async function openAlerts() {
    answerServer('GET', '/channels/channel-1/alerts', {
      status: 200,
      body: { level: 'mentions', choices: ['mentions', 'off'] },
    })
    await fireEvent.press(screen.getByRole('button', { name: 'Alerts' }))
    await screen.findByText('Alert level')
  }

  async function comeBack() {
    await testRouter.back()
    await layOutChat()
  }

  test('is still there after a look at Alerts, and its send carries the mention and both choices, then clears them', async () => {
    const socket = await writeMessage()
    await openAlerts()
    const people = holdServer('GET', '/channels/channel-1/people')

    await comeBack()

    expectWritten()
    expect(people.count).toBe(1)
    await tapSend()
    expect(socket.sent).toMatchObject([
      { body: TEXT.trim(), mentions: ['person-3'], teamAnnouncement: true, urgent: true },
    ])
    expectEmpty()

    await fireEvent.changeText(field(), TEXT)
    await tapSend()
    expect(socket.sent).toHaveLength(2)
    expect(socket.sent[1]).toMatchObject({ body: TEXT.trim() })
    for (const kept of ['mentions', 'teamAnnouncement', 'urgent']) {
      expect(socket.sent[1]).not.toHaveProperty(kept)
    }
  })

  test('stays in its own channel when a link opens another one over it', async () => {
    await writeMessage()
    await openAlerts()
    answerServer('GET', '/channels/channel-2/messages', {
      status: 200,
      body: { messages: [], authors: [] },
    })
    answerServer('GET', '/channels/channel-2/people', { status: 200, body: NAMED })

    await openLink('phon://channels/channel-2?name=Worship&leads=true')
    await layOutChat()

    expect(screen).toHavePathname('/channels/channel-2')
    expectEmpty()
    await testRouter.back()
    await comeBack()
    expect(screen).toHavePathname('/channels/channel-1')
    expectWritten()
  })

  test.each([
    ['while the channel is open', async (evict: () => Promise<void>) => evict()],
    [
      'while Alerts is open',
      async () => {
        await openAlerts()
        await comeBack()
      },
    ],
  ])(
    'goes when the person is taken out of the channel %s, also after they leave and come back',
    async (_label, takenOut) => {
      const socket = await writeMessage()
      answerServer('GET', '/channels/channel-1/messages', {
        status: 404,
        body: { problem: 'not-found' },
      })
      const expectNoComposer = () => {
        expect(screen.getByText('This channel is not available')).toBeOnTheScreen()
        expect(screen.queryByPlaceholderText('Type a message...')).toBeNull()
      }

      await takenOut(socket.evict)
      expectNoComposer()

      await openAlerts()
      const history = holdServer('GET', '/channels/channel-1/messages')
      await comeBack()
      expectEmpty()
      await history.answer(0, { status: 404, body: { problem: 'not-found' } })
      expectNoComposer()
    },
  )
})
