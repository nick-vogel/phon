import { fireEvent, screen, testRouter } from 'expo-router/testing-library'
import { answerServer, planningCenterAnswers } from './fakes'
import { startApp } from './start-app'
import { findSignInButton } from './steps'
import { connectSyncAccountFromSignIn, SYNC_CONNECTED_LINE } from './sync-connect'

// What these tests cannot observe, and the Simulator walk that covers it: see `startApp`. The
// success line lives in module state, which carries from test to test within this file, so each
// test connects the sync account itself rather than rely on what an earlier test left.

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

  await fireEvent.press(await findSignInButton())

  expect(await screen.findByText('Sign-in was cancelled.')).toBeOnTheScreen()
  expect(screen.queryByText(SYNC_CONNECTED_LINE)).not.toBeOnTheScreen()
})

test('the sync account success line clears when a church connect starts', async () => {
  await showSyncConnectedLine()
  planningCenterAnswers('cancel')

  await fireEvent.press(screen.getByRole('button', { name: 'Connect your church' }))

  expect(await screen.findByText('Sign-in was cancelled.')).toBeOnTheScreen()
  expect(screen.queryByText(SYNC_CONNECTED_LINE)).not.toBeOnTheScreen()
})

test('the sync account success line clears when the email code sign-in starts', async () => {
  await showSyncConnectedLine()

  await fireEvent.press(screen.getByRole('button', { name: 'Sign in with an email code' }))
  await testRouter.back('/sign-in')

  expect(await findSignInButton()).toBeOnTheScreen()
  expect(screen.queryByText(SYNC_CONNECTED_LINE)).not.toBeOnTheScreen()
})

test('the sync account success line clears when another sync account connect starts', async () => {
  await showSyncConnectedLine()

  await fireEvent.press(screen.getByRole('button', { name: "Connect your church's sync account" }))
  await testRouter.back('/sign-in')

  expect(await findSignInButton()).toBeOnTheScreen()
  expect(screen.queryByText(SYNC_CONNECTED_LINE)).not.toBeOnTheScreen()
})
