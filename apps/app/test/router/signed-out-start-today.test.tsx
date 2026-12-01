import { screen } from 'expo-router/testing-library'
import { startApp } from './start-app'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`.

// Pins why the `failing` test in `signed-out-start.test.tsx` fails, so it cannot pass for another
// reason such as a broken fake: a signed-out start opens the sync account screen (phon#3). The
// phon#3 fix makes this test fail, and deletes it in the same commit that turns the other into a
// plain `test`.
test('a signed-out start opens the sync account screen until phon#3 is fixed', async () => {
  await startApp()

  expect(await screen.findByRole('button', { name: 'Connect the sync account' })).toBeOnTheScreen()
})
