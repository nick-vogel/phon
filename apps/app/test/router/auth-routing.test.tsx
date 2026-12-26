import { router } from 'expo-router'
import { fireEvent, screen } from 'expo-router/testing-library'
import { act } from 'react'
import { channelsChanged } from '../../src/api/client'
import { saveSession } from '../../src/api/session'
import type * as Push from '../../src/push'
import { markUrgentSetupSeen } from '../../src/urgent-setup'
import { alertAnswers, answerServer, holdServer, openLink, planningCenterAnswers } from './fakes'
import { startApp } from './start-app'
import { findSignInButton, openSyncAccountScreen } from './steps'

// What these tests cannot observe, and the Simulator walk that covers them: see `startApp`.
// Full `phon://` cold-start URLs are covered by `test/native-intent.test.ts`.
// `reset.ts` calls `clearSession()` between tests, which leaves `session.loaded` true; a true
// unread cold-start SecureStore read is covered in `signed-out-start.test.tsx`.

const AUTH_RETURNS = [
  'phon://connect?code=test-code&state=test-state',
  'phon://sign-in?code=test-code&state=test-state',
]

test('a signed-out launch on a link to a signed-in screen opens the sign-in screen', async () => {
  await startApp({ initialUrl: '/settings' })

  expect(await findSignInButton()).toBeOnTheScreen()
})

test('a signed-out launch on the sync account return link opens the sign-in screen', async () => {
  await startApp({ initialUrl: '/connect' })

  expect(await findSignInButton()).toBeOnTheScreen()
})

test('a signed-out launch on a link the app has no screen for opens the sign-in screen', async () => {
  await startApp({ initialUrl: '/no-such-screen' })

  expect(await findSignInButton()).toBeOnTheScreen()
})

// The email code sign-in screen only ever opens on top of the sign-in screen, so its Back leads
// there; opening directly on it would make it the stack's root, with no way back.
test('a signed-out launch on the email code sign-in link opens the sign-in screen', async () => {
  await startApp({ initialUrl: '/email-sign-in' })

  expect(await findSignInButton()).toBeOnTheScreen()
})

test('the auth session return links leave the sign-in screen in place', async () => {
  await startApp({ initialUrl: '/sign-in' })
  await findSignInButton()

  for (const link of AUTH_RETURNS) {
    await openLink(link)
    expect(await findSignInButton()).toBeOnTheScreen()
    expect(screen.queryByRole('button', { name: 'Connect the sync account' })).toBeNull()
  }
})

test('the auth session return links leave the email code sign-in screen in place', async () => {
  answerServer('GET', '/churches', { status: 200, body: { churches: [] } })
  await startApp({ initialUrl: '/sign-in' })
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign in with an email code' }))
  await screen.findByRole('header', { name: 'Pick your church' })

  for (const link of AUTH_RETURNS) {
    await openLink(link)
    expect(await screen.findByRole('header', { name: 'Pick your church' })).toBeOnTheScreen()
  }
})

// Seen on a phone (phon#3): a member who opened the sync account screen before signing in must land
// on the sign-in screen after signing out, not back on `/connect`.
test('a member who opened the sync account screen before signing in lands on the sign-in screen after signing out', async () => {
  await startApp({ initialUrl: '/sign-in' })
  await openSyncAccountScreen()
  await act(async () => router.back())

  planningCenterAnswers('approve')
  answerServer('POST', '/auth/session', { status: 200, body: { token: 'test-session' } })
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  await fireEvent.press(await findSignInButton())
  await fireEvent.press(await screen.findByRole('button', { name: 'Done' }))
  await fireEvent.press(await screen.findByRole('button', { name: 'Settings' }))

  alertAnswers('Sign out')
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }))

  expect(await findSignInButton()).toBeOnTheScreen()
})

// phon#117: the number the member's channel list put on the app icon goes with their session. The
// icon itself is the phone's: the phone's answer to each set is the stand-in's.
describe("the app icon's number", () => {
  const list = (mentions: number) => ({
    status: 200,
    body: {
      channels: [{ id: 'channel-1', name: 'Welcome', kind: 'open', canPost: true, mentions }],
    },
  })
  let icon: number
  let setBadge: jest.SpyInstance

  beforeEach(() => {
    // A push left a number before the app opened.
    icon = 2
    // `fakes.ts` mocks the module, and the app calls through the mock's own object.
    setBadge = jest
      .spyOn(jest.requireMock<typeof Push>('../../src/push'), 'setAppBadgeCount')
      .mockImplementation(async (count) => {
        icon = count
        return true
      })
  })
  afterEach(() => {
    setBadge.mockRestore()
  })

  /** Opens the app signed in, with three unread mentions. */
  async function openSignedIn() {
    await saveSession('test-session')
    await markUrgentSetupSeen()
    answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
    answerServer('GET', '/channels', list(3))
    await startApp({ initialUrl: '/' })
    await screen.findByRole('button', { name: /^Welcome/ })
    expect(icon).toBe(3)
  }

  async function signOut() {
    await fireEvent.press(await screen.findByRole('button', { name: 'Settings' }))
    alertAnswers('Sign out')
    await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }))
  }

  test('goes when the member signs out', async () => {
    await openSignedIn()

    await signOut()

    await findSignInButton()
    expect(icon).toBe(0)
  })

  test('goes when the server ended the session, as when an admin signs the member out everywhere', async () => {
    await openSignedIn()
    answerServer('GET', '/channels', { status: 401 })

    await act(async () => channelsChanged())

    await findSignInButton()
    expect(icon).toBe(0)
  })

  test('stays gone when a channel list asked for before the sign-out answers after it', async () => {
    await openSignedIn()
    const late = holdServer('GET', '/channels')
    await act(async () => channelsChanged())
    expect(late.count).toBe(1)
    await signOut()
    await findSignInButton()

    await late.answer(0, list(5))

    expect(icon).toBe(0)
  })

  test('never holds up a sign-out, whatever the phone answers', async () => {
    await openSignedIn()
    const asked: number[] = []
    setBadge.mockImplementation((count: number) => {
      asked.push(count)
      return new Promise(() => {})
    })

    await signOut()

    expect(await findSignInButton()).toBeOnTheScreen()
    expect(asked).toEqual([0])
  })
})
