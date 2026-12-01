import { fireEvent, screen, testRouter } from 'expo-router/testing-library'
import { answerServer, planningCenterAnswers } from './fakes'
import { startApp } from './start-app'
import { connectSyncAccountFromSignIn, SYNC_CONNECTED_LINE } from './sync-connect'

// What these tests cannot observe, and the Simulator walk that covers it: see `startApp`. Each test
// connects the sync account first, so the success line shows whatever an earlier test in this file
// left.

beforeEach(() => {
  answerServer('POST', '/connect', { status: 204 })
})

async function showSyncConnectedLine(): Promise<void> {
  planningCenterAnswers('approve')
  await startApp({ initialUrl: '/sign-in' })
  await connectSyncAccountFromSignIn()
  await screen.findByText(SYNC_CONNECTED_LINE)
}

test('the sync account success line clears when a Planning Center sign-in starts', async () => {
  await showSyncConnectedLine()
  planningCenterAnswers('cancel')

  await fireEvent.press(screen.getByRole('button', { name: 'Sign in with Planning Center' }))

  expect(await screen.findByText('Sign-in was cancelled.')).toBeOnTheScreen()
  expect(screen.queryByText(SYNC_CONNECTED_LINE)).not.toBeOnTheScreen()
})

// "Connect your church" shows only after a sign-in Phon does not know, so the person signs in
// first, then connects the sync account, and the sign-in screen keeps both lines until the church
// connect starts.
test('the sync account success line clears when a church connect starts', async () => {
  planningCenterAnswers('approve')
  answerServer('POST', '/auth/session', { status: 403, body: { problem: 'not-known' } })
  await startApp({ initialUrl: '/sign-in' })
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign in with Planning Center' }))
  await connectSyncAccountFromSignIn()
  await screen.findByText(SYNC_CONNECTED_LINE)
  planningCenterAnswers('cancel')

  await fireEvent.press(screen.getByRole('button', { name: 'Connect your church' }))

  expect(await screen.findByText('Sign-in was cancelled.')).toBeOnTheScreen()
  expect(screen.queryByText(SYNC_CONNECTED_LINE)).not.toBeOnTheScreen()
})

test('the sync account success line clears when the email code sign-in starts', async () => {
  await showSyncConnectedLine()

  await fireEvent.press(screen.getByRole('button', { name: 'Sign in with an email code' }))
  await testRouter.back('/sign-in')

  expect(
    await screen.findByRole('button', { name: 'Sign in with Planning Center' }),
  ).toBeOnTheScreen()
  expect(screen.queryByText(SYNC_CONNECTED_LINE)).not.toBeOnTheScreen()
})

test('the sync account success line clears when another sync account connect starts', async () => {
  await showSyncConnectedLine()

  await fireEvent.press(screen.getByRole('button', { name: "Connect your church's sync account" }))
  await testRouter.back('/sign-in')

  expect(
    await screen.findByRole('button', { name: 'Sign in with Planning Center' }),
  ).toBeOnTheScreen()
  expect(screen.queryByText(SYNC_CONNECTED_LINE)).not.toBeOnTheScreen()
})
