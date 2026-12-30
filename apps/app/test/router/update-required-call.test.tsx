import { act, screen } from 'expo-router/testing-library'
import { member } from '../fixtures'
import { answerServer, pushWaits, storeSession, tapPush } from './fakes'
import { signIn } from './signed-in'
import { startApp } from './start-app'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`. The
// Simulator demo of phon#46 shows the update screen against a local Worker whose minimum is above
// the app's version. Kept in its own file so `update-required.ts` keeps its production one-way
// latch with no test-only reset hook.

test('a 426 from a server call shows the update screen in place of every other screen', async () => {
  storeSession('test-session')
  // The start asks for all three at once, and the server refuses each.
  for (const path of ['/me/oversight-notice', '/me', '/channels']) {
    answerServer('GET', path, { status: 426, body: { problem: 'update-required' } })
  }

  await startApp({ initialUrl: '/' })

  expect(await screen.findByRole('header', { name: 'Update Phon' })).toBeOnTheScreen()
  // The store listings do not exist yet, so the screen sends the person to the store by name.
  expect(screen.getByText('Update Phon from the App Store to keep using it.')).toBeOnTheScreen()
  expect(screen.queryByRole('button')).not.toBeOnTheScreen()
  expect(screen.queryByText('Before you start')).not.toBeOnTheScreen()
})

// Runs after the test above, whose latch stays on for the rest of the file.
test('a tapped notification opens nothing over the update screen', async () => {
  await signIn({ me: member({ flags: { release_push_taps: true } }) })
  await tapPush({ channelId: 'channel-1', messageId: 'message-1' })

  await startApp({ initialUrl: '/' })

  expect(await screen.findByRole('header', { name: 'Update Phon' })).toBeOnTheScreen()
  await act(async () => {})
  expect(pushWaits()).toBe(true)
})
