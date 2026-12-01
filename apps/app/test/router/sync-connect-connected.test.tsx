import { screen } from 'expo-router/testing-library'
import { answerServer, planningCenterAnswers } from './fakes'
import { startApp } from './start-app'
import { connectSyncAccountFromSignIn, SYNC_CONNECTED_LINE } from './sync-connect'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`.

// Starts at the sign-in path, not at `/`, so it holds whichever screen a signed-out start opens
// (phon#3).
test('a connected sync account returns to the sign-in screen, which says it is connected', async () => {
  planningCenterAnswers('approve')
  answerServer('POST', '/connect', { status: 204 })
  await startApp({ initialUrl: '/sign-in' })

  await connectSyncAccountFromSignIn()

  expect(await screen.findByText(SYNC_CONNECTED_LINE)).toBeOnTheScreen()
  expect(screen.getByRole('button', { name: 'Sign in with Planning Center' })).toBeOnTheScreen()
  expect(screen.queryByRole('button', { name: 'Connect the sync account' })).not.toBeOnTheScreen()
})
