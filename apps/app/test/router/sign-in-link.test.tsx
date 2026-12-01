import { startApp } from './start-app'
import { findSignInButton } from './steps'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`.

// The layout guards `sign-in` with `!signedIn`, so with no stored session its path is open.
test('a signed-out person who opens the sign-in path sees the sign-in screen', async () => {
  await startApp({ initialUrl: '/sign-in' })

  expect(await findSignInButton()).toBeOnTheScreen()
})
