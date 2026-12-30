import { screen, waitFor } from 'expo-router/testing-library'
import { member } from '../../../../apps/app/test/fixtures'
import {
  answerServer,
  holdServer,
  pushWaits,
  tapPush,
} from '../../../../apps/app/test/router/fakes'
import { signIn } from '../../../../apps/app/test/router/signed-in'
import { startApp } from '../../../../apps/app/test/router/start-app'

test('a tap for a removed channel lands on a list without that channel', async () => {
  const current = { id: 'channel-2', name: 'Fresh', kind: 'open', canPost: true } as const
  const removed = { id: 'channel-1', name: 'Welcome', kind: 'private', canPost: true } as const
  await signIn({
    me: member({ flags: { release_push_taps: true } }),
    channels: { channels: [current, removed] },
  })
  await tapPush({ channelId: 'channel-1', messageId: 'message-1' })
  const check = holdServer('GET', '/me/oversight-notice')
  const app = await startApp({ initialUrl: '/' })
  const fresh = holdServer('GET', '/channels')
  await check.answer(0, { status: 200, body: { seen: true } })

  await waitFor(() => expect(fresh.count).toBeGreaterThan(0))
  const answer = { status: 200, body: { channels: [current] } }
  answerServer('GET', '/channels', answer)
  for (let i = 0; i < fresh.count; i++) await fresh.answer(i, answer)
  await waitFor(() => expect(pushWaits()).toBe(false))
  expect(app.getPathname()).toBe('/')
  expect(await screen.findByRole('button', { name: /^Fresh/ })).toBeOnTheScreen()
  expect(screen.queryAllByRole('button', { name: /^(Fresh|Welcome)/ })).toHaveLength(1)
})
