import { screen, testRouter } from 'expo-router/testing-library'
import { answerServer, type PlanningCenterAnswer, planningCenterAnswers } from './fakes'
import { startApp } from './start-app'
import { connectSyncAccountFromSignIn, SYNC_CONNECTED_LINE } from './sync-connect'

// What these tests cannot observe, and the Simulator walk that covers it: see `startApp`. Back is
// the header's back button, which is native and has no element under Jest, so a test goes back as
// that button does, with `testRouter.back`. The walk taps the real button.

test.each<{
  ending: string
  planningCenter: PlanningCenterAnswer
  server: Parameters<typeof answerServer>[2]
  outcome: RegExp
}>([
  {
    ending: 'a sync account that is not an administrator',
    planningCenter: 'approve',
    server: { status: 403, body: { problem: 'not-administrator' } },
    outcome: /is not an organization administrator\./,
  },
  {
    ending: 'a failed connect',
    planningCenter: 'approve',
    server: { status: 500 },
    outcome: /^Could not connect the sync account\./,
  },
  // The server would connect, so only the cancel keeps the screen.
  {
    ending: 'a cancelled connect',
    planningCenter: 'cancel',
    server: { status: 204 },
    outcome: /^Connecting was cancelled\./,
  },
])(
  'after $ending the sync account screen stays with its outcome, and Back returns to sign-in',
  async ({ planningCenter, server, outcome }) => {
    planningCenterAnswers(planningCenter)
    answerServer('POST', '/connect', server)
    await startApp({ initialUrl: '/sign-in' })

    await connectSyncAccountFromSignIn()

    expect(await screen.findByText(outcome)).toBeOnTheScreen()
    expect(screen.getByRole('button', { name: 'Connect the sync account' })).toBeOnTheScreen()

    await testRouter.back('/sign-in')

    expect(
      await screen.findByRole('button', { name: 'Sign in with Planning Center' }),
    ).toBeOnTheScreen()
    expect(screen.queryByText(SYNC_CONNECTED_LINE)).not.toBeOnTheScreen()
  },
)
