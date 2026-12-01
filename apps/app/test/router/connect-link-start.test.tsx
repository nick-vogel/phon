import { screen } from 'expo-router/testing-library'
import { startApp } from './start-app'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`. It starts
// on the path `/connect`, which reaches `redirectSystemPath` with `initial: true`; the full
// `phon://connect` a phone hands it is covered by `test/native-intent.test.ts`.

// The sync account connect returns to `phon://connect`, and the development client can open the
// app on that link again on a cold start (phon#3).
test('a signed-out cold start on the sync account return link opens the sign-in screen', async () => {
  await startApp({ initialUrl: '/connect' })

  expect(
    await screen.findByRole('button', { name: 'Sign in with Planning Center' }),
  ).toBeOnTheScreen()
})
