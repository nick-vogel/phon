import type { Message } from '@phon/api-types'
import { router } from 'expo-router'
import { act, screen, waitFor } from 'expo-router/testing-library'
import { member, message } from '../fixtures'
import { installChannelSocket } from './channel-socket'
import { layOutChat } from './chat-layout'
import { answerServer, tapPush } from './fakes'
import { signIn } from './signed-in'
import { startApp } from './start-app'

// Coming back to a channel that a tapped notification opened. It draws
// the chat library's own list. Every view is a made-up 800 points high, so a few rows fill a screen.

const sent = (count: number): { status: number; body: { messages: Message[]; authors: [] } } => ({
  status: 200,
  body: {
    messages: Array.from({ length: count }, (_, minute) =>
      message({
        id: `m${minute}`,
        body: `text ${minute}`,
        sentAt: `2026-12-01T10:${String(minute).padStart(2, '0')}:00.000Z`,
      }),
    ),
    authors: [],
  },
})

test.each([
  ['an older message', 'm5'],
  ['the newest message', 'm29'],
  ['no message', undefined],
])(
  'a channel opened at %s shows its newest when the person comes back to it',
  async (_what, id) => {
    installChannelSocket()
    await signIn({ me: member({ flags: { release_push_taps: true } }) })
    answerServer('GET', '/channels/channel-1/messages', sent(30))
    const app = await startApp()
    await act(async () => {})
    if (id === undefined) await act(async () => router.push('/channels/channel-1'))
    else await tapPush({ channelId: 'channel-1', messageId: id })
    await waitFor(() => expect(app.getPathname()).toBe('/channels/channel-1'))
    await layOutChat()

    await act(async () => router.push('/channel-alerts?channelId=channel-1&name=Welcome'))
    answerServer('GET', '/channels/channel-1/messages', sent(50))
    await act(async () => router.back())
    await waitFor(() => expect(app.getPathname()).toBe('/channels/channel-1'))
    await layOutChat()

    expect(screen.getByText('text 49')).toBeOnTheScreen()
  },
)
