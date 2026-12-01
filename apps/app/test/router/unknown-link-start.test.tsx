import { startApp } from './start-app'
import { findSignInButton } from './steps'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`.

test('a signed-out cold start on a link the app has no screen for opens the sign-in screen', async () => {
  await startApp({ initialUrl: '/no-such-screen' })

  expect(await findSignInButton()).toBeOnTheScreen()
})
