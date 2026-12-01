import { startApp } from './start-app'
import { findSignInButton } from './steps'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`. The full
// `phon://email-sign-in` a phone hands the link rewrite is covered by `test/native-intent.test.ts`.

// The email code sign-in screen only ever opens on top of the sign-in screen, so its Back leads
// there; a cold start on it would make it the stack's root, with no way back.
test('a signed-out cold start on the email code sign-in link opens the sign-in screen', async () => {
  await startApp({ initialUrl: '/email-sign-in' })

  expect(await findSignInButton()).toBeOnTheScreen()
})
