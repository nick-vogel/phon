import type { ChannelList, Member } from '@phon/api-types'
import { fireEvent, screen, testRouter } from 'expo-router/testing-library'
import { AccessibilityInfo } from 'react-native'
import { alertAnswers, answerServer, planningCenterAnswers } from './fakes'
import { startApp } from './start-app'
import { findSignInButton, openSyncAccountScreen } from './steps'
import { connectSyncAccountFromSignIn, SYNC_CONNECTED_LINE } from './sync-connect'

// What these tests cannot observe, and the Simulator walk that covers them: see `startApp`.
// React Native's Jest preset mocks `AccessibilityInfo`, so these verify what the app hands the
// screen reader; VoiceOver itself is covered in the Simulator walk.

const announce = AccessibilityInfo.announceForAccessibility as jest.Mock

const MEMBER: Member = {
  personId: 'person-1',
  name: 'Ruth Example',
  role: 'member',
  canCreate: [],
  canAssignRoles: false,
  canReadOversight: false,
  canMarkUrgent: false,
  canManageBirthdates: false,
  canModerate: false,
}

const ADMIN: Member = {
  ...MEMBER,
  role: 'admin',
  canCreate: ['open', 'private'],
  canAssignRoles: true,
  canReadOversight: true,
  canMarkUrgent: true,
  canManageBirthdates: true,
  canModerate: true,
}

const CHANNELS: ChannelList = {
  channels: [{ id: 'channel-1', name: 'Welcome team', kind: 'team', canPost: true }],
}

beforeEach(() => {
  announce.mockClear()
})

async function showSyncConnectedLine(): Promise<void> {
  answerServer('POST', '/connect', { status: 204 })
  planningCenterAnswers('approve')
  await startApp({ initialUrl: '/sign-in' })
  await connectSyncAccountFromSignIn()
  await screen.findByText(SYNC_CONNECTED_LINE)
}

test('a connect for a church that already has an admin says to ask one of its admins', async () => {
  answerServer('POST', '/auth/connect', { status: 409, body: { problem: 'already-connected' } })
  planningCenterAnswers('approve')
  await startApp({ initialUrl: '/sign-in' })

  await fireEvent.press(await screen.findByRole('button', { name: 'Connect your church' }))

  expect(
    await screen.findByText(
      'Your church is already connected to Phon. Ask one of its admins to add you.',
    ),
  ).toBeOnTheScreen()
})

test('the screen reader is handed the sign-in screen outcome when it appears', async () => {
  planningCenterAnswers('approve')
  answerServer('POST', '/auth/connect', { status: 403, body: { problem: 'not-administrator' } })
  await startApp({ initialUrl: '/sign-in' })
  await findSignInButton()

  await fireEvent.press(screen.getByRole('button', { name: 'Connect your church' }))

  const line = await screen.findByText(/Only a Planning Center administrator/)
  expect(announce).toHaveBeenCalledWith(line.props.children)
})

test('the screen reader is handed the sync account screen outcome when it appears', async () => {
  planningCenterAnswers('cancel')
  await startApp({ initialUrl: '/sign-in' })
  await openSyncAccountScreen()

  await fireEvent.press(screen.getByRole('button', { name: 'Connect the sync account' }))

  const line = await screen.findByText('Connecting was cancelled.')
  expect(announce).toHaveBeenCalledWith(line.props.children)
})

test('a connected sync account returns to sign-in, shows the success line, and announces it', async () => {
  planningCenterAnswers('approve')
  answerServer('POST', '/connect', { status: 204 })
  await startApp({ initialUrl: '/sign-in' })
  await findSignInButton()
  expect(announce).not.toHaveBeenCalled()

  await connectSyncAccountFromSignIn()

  const line = await screen.findByText(SYNC_CONNECTED_LINE)
  expect(await findSignInButton()).toBeOnTheScreen()
  expect(screen.queryByRole('button', { name: 'Connect the sync account' })).not.toBeOnTheScreen()
  expect(announce).toHaveBeenCalledWith(line.props.children)
})

test('the sync account success line clears when a Planning Center sign-in starts', async () => {
  await showSyncConnectedLine()
  planningCenterAnswers('cancel')

  await fireEvent.press(await findSignInButton())

  expect(await screen.findByText('Sign-in was cancelled.')).toBeOnTheScreen()
  expect(screen.queryByText(SYNC_CONNECTED_LINE)).not.toBeOnTheScreen()
})

test('the sync account success line clears when navigating to email code sign-in', async () => {
  await showSyncConnectedLine()

  await fireEvent.press(screen.getByRole('button', { name: 'Sign in with an email code' }))
  await testRouter.back('/sign-in')

  expect(await findSignInButton()).toBeOnTheScreen()
  expect(screen.queryByText(SYNC_CONNECTED_LINE)).not.toBeOnTheScreen()
})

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

test('a member the roster sync knows signs out, connects the church, and gets the admin rows in Settings', async () => {
  answerServer('POST', '/auth/session', { status: 200, body: { token: 'member-session' } })
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  answerServer('POST', '/me/sign-out', { status: 204 })
  planningCenterAnswers('approve')
  await startApp({ initialUrl: '/sign-in' })

  await fireEvent.press(await findSignInButton())
  await fireEvent.press(await screen.findByRole('button', { name: 'Done' }))
  await fireEvent.press(await screen.findByRole('button', { name: 'Settings' }))
  await screen.findByRole('button', { name: 'Sign out' })
  expect(screen.queryByRole('button', { name: 'Roles' })).toBeNull()

  alertAnswers('Sign out')
  await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }))
  await findSignInButton()
  answerServer('POST', '/auth/connect', { status: 200, body: { token: 'admin-session' } })
  answerServer('GET', '/me', { status: 200, body: ADMIN })
  await fireEvent.press(await screen.findByRole('button', { name: 'Connect your church' }))

  expect(await screen.findByRole('button', { name: /^Welcome team/ })).toBeOnTheScreen()
  await fireEvent.press(screen.getByRole('button', { name: 'Settings' }))
  expect(await screen.findByRole('button', { name: 'Roles' })).toBeOnTheScreen()
})
