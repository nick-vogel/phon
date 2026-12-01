import { fireEvent, screen } from 'expo-router/testing-library'
import { answerServer, planningCenterAnswers } from './fakes'
import { startApp } from './start-app'
import { findSignInButton } from './steps'
import { connectSyncAccountFromSignIn, SYNC_CONNECTED_LINE } from './sync-connect'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`.

// phon#7, user story 10: an old result does not sit beside a new one.
test('a sync account connect that finishes takes an earlier sign-in outcome off the sign-in screen', async () => {
  planningCenterAnswers('approve')
  answerServer('POST', '/auth/session', { status: 403, body: { problem: 'not-known' } })
  answerServer('POST', '/connect', { status: 204 })
  await startApp({ initialUrl: '/sign-in' })
  await fireEvent.press(await findSignInButton())
  await screen.findByText(/Phon does not know you for this church yet/)

  await connectSyncAccountFromSignIn()

  expect(await screen.findByText(SYNC_CONNECTED_LINE)).toBeOnTheScreen()
  expect(screen.queryByText(/Phon does not know you for this church yet/)).toBeNull()
})
