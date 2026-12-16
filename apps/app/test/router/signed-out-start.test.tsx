import { startApp } from './start-app'
import { findSignInButton } from './steps'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`.
// Kept in its own file so `session.ts` starts unread (`loaded: false`) and exercises the cold-start
// SecureStore read regardless of test order.

// A signed-out start at `/`, the channel list, which the layout guards (phon#3).
test('a signed-out cold start opens the sign-in screen', async () => {
  await startApp()

  expect(await findSignInButton()).toBeOnTheScreen()
})
