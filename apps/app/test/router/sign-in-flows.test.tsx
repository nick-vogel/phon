import type { ChannelList, Member } from '@phon/api-types'
import { userEvent } from '@testing-library/react-native'
import { fireEvent, screen, testRouter, waitFor } from 'expo-router/testing-library'
import { AccessibilityInfo, StyleSheet } from 'react-native'
import { alertAnswers, answerServer, holdServer, planningCenterAnswers } from './fakes'
import { startApp } from './start-app'
import { findSignInButton, openSyncAccountScreen } from './steps'
import { connectSyncAccountFromSignIn, SYNC_CONNECTED_LINE } from './sync-connect'

function insideScrollView(node: { parent: { type: unknown; parent: unknown } | null }): boolean {
  let at = node.parent as { type: unknown; parent: unknown } | null
  while (at !== null) {
    if (at.type === 'RCTScrollView') return true
    at = at.parent as { type: unknown; parent: unknown } | null
  }
  return false
}

// What these tests cannot observe, and the Simulator walk that covers them: see `startApp`.
// React Native's Jest preset mocks `AccessibilityInfo`, so these verify what the app hands the
// screen reader; VoiceOver itself is covered in the Simulator walk.

/** The sides of a rendered choice that draw a line around it. */
function edges(choice: { props: { style?: unknown } }): string[] {
  const style = StyleSheet.flatten(choice.props.style as object) as Record<string, unknown>
  return ['Top', 'Right', 'Bottom', 'Left'].filter(
    (side) => Number(style[`border${side}Width`]) > 0,
  )
}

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

// Jest lays nothing out, so this cannot see the largest Dynamic Type size itself. It holds the
// rule the screen's styles rest on: what scrolls is never cut off, and a text with no line limit
// grows with the size. A pass at the largest size in the Simulator covers the real layout.
test('the setup note and buttons scroll with the sign-in screen and grow with the text size', async () => {
  await startApp({ initialUrl: '/sign-in' })
  const note = await screen.findByText(/Setting up Phon for your church/)
  const setup = [
    note,
    screen.getByRole('button', { name: 'Connect your church' }),
    screen.getByRole('button', { name: "Connect your church's sync account" }),
  ]

  for (const element of setup) expect(insideScrollView(element)).toBe(true)
  expect(note.props.numberOfLines).toBeUndefined()
  expect(note.props.allowFontScaling).not.toBe(false)
})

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

test('a connect the age rule refuses says Phon cannot add the person, not to try again', async () => {
  answerServer('POST', '/auth/connect', { status: 403, body: { problem: 'not-eligible' } })
  planningCenterAnswers('approve')
  await startApp({ initialUrl: '/sign-in' })

  await fireEvent.press(await screen.findByRole('button', { name: 'Connect your church' }))

  expect(await screen.findByText(/Phon cannot add you/)).toBeOnTheScreen()
  expect(screen.queryByText(/Please try again/)).not.toBeOnTheScreen()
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

// phon#122
test('the screen reader is handed the email sign-in notice each time one appears', async () => {
  answerServer('GET', '/churches', {
    status: 200,
    body: { churches: [{ churchId: 'church-1', name: 'Riverside Chapel' }] },
  })
  answerServer('POST', '/auth/email/code', { status: 204 })
  answerServer('POST', '/auth/email/session', { status: 400, body: {} })
  await startApp({ initialUrl: '/sign-in' })
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign in with an email code' }))
  await fireEvent.press(await screen.findByRole('button', { name: 'Riverside Chapel' }))
  await fireEvent.changeText(screen.getByLabelText('Email address'), 'ruth@example.com')
  expect(announce).not.toHaveBeenCalled()

  await fireEvent.press(screen.getByRole('button', { name: 'Send a code' }))
  const sent = (await screen.findByText(/we sent it a code/)).props.children
  expect(announce.mock.calls).toEqual([[sent]])

  await fireEvent.changeText(screen.getByLabelText('Sign-in code'), '111111')
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }))
  const wrong = (await screen.findByText(/That code did not work/)).props.children
  expect(announce.mock.calls).toEqual([[sent], [wrong]])

  // The same words again are a new answer.
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }))
  await waitFor(() => expect(announce.mock.calls).toEqual([[sent], [wrong], [wrong]]))
})

// phon#126
test('the screen reader is handed the reason each time the church list does not load, and nothing when it does', async () => {
  answerServer('GET', '/churches', { status: 500, body: {} })
  await startApp({ initialUrl: '/sign-in' })
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign in with an email code' }))
  const failed = (await screen.findByText(/Something went wrong/)).props.children
  expect(announce.mock.calls).toEqual([[failed]])

  // The same words again are a new answer.
  const retry = holdServer('GET', '/churches')
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }))
  expect(screen.queryByText(failed)).toBeNull()
  expect(announce.mock.calls).toEqual([[failed]])
  await retry.answer(0, { status: 500, body: {} })
  expect(announce.mock.calls).toEqual([[failed], [failed]])

  answerServer('GET', '/churches', { status: 429, body: {} })
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }))
  const wait = (await screen.findByText(/Too many tries/)).props.children
  expect(announce.mock.calls).toEqual([[failed], [failed], [wait]])

  answerServer('GET', '/churches', {
    status: 200,
    body: { churches: [{ churchId: 'church-1', name: 'Riverside Chapel' }] },
  })
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }))
  await screen.findByRole('button', { name: 'Riverside Chapel' })
  expect(announce.mock.calls).toEqual([[failed], [failed], [wait]])
})

// phon#128. Jest draws nothing, so this holds that each choice is a row of one edged group. How
// the edge looks in light and dark mode is for the Simulator walk.
test('the churches and the names to pick from are the edged rows of a list, and a name takes one press', async () => {
  answerServer('GET', '/churches', {
    status: 200,
    body: {
      churches: [
        { churchId: 'church-1', name: 'Riverside Chapel' },
        { churchId: 'church-2', name: 'Hilltop Chapel' },
      ],
    },
  })
  answerServer('POST', '/auth/email/code', { status: 204 })
  answerServer('POST', '/auth/email/session', {
    status: 200,
    body: {
      choiceToken: 'choice-1',
      people: [
        { personId: 'ruth', name: 'Ruth Example' },
        { personId: 'tess', name: 'Tess Example' },
      ],
    },
  })
  await startApp({ initialUrl: '/sign-in' })
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign in with an email code' }))

  const church = await screen.findByRole('button', { name: 'Riverside Chapel' })
  expect(edges(church)).toEqual(['Top', 'Right', 'Bottom', 'Left'])
  expect(edges(screen.getByRole('button', { name: 'Hilltop Chapel' }))).toEqual([
    'Right',
    'Bottom',
    'Left',
  ])

  await fireEvent.press(church)
  await fireEvent.changeText(screen.getByLabelText('Email address'), 'ruth@example.com')
  await fireEvent.press(screen.getByRole('button', { name: 'Send a code' }))
  await fireEvent.changeText(await screen.findByLabelText('Sign-in code'), '111111')
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }))

  const ruth = await screen.findByRole('button', { name: 'Ruth Example' })
  expect(edges(ruth)).toEqual(['Top', 'Right', 'Bottom', 'Left'])
  expect(edges(screen.getByRole('button', { name: 'Tess Example' }))).toEqual([
    'Right',
    'Bottom',
    'Left',
  ])

  const chosen = holdServer('POST', '/auth/email/choice')
  await fireEvent.press(ruth)
  await fireEvent.press(screen.getByRole('button', { name: 'Ruth Example' }))
  await fireEvent.press(screen.getByRole('button', { name: 'Tess Example' }))
  expect(chosen.count).toBe(1)
  await chosen.answer(0, { status: 500, body: {} })
  expect(await screen.findByText(/Something went wrong/)).toBeOnTheScreen()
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

test('the sync account success line clears when a church connect starts', async () => {
  await showSyncConnectedLine()
  planningCenterAnswers('cancel')

  await fireEvent.press(screen.getByRole('button', { name: 'Connect your church' }))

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

test('the sync account success line clears when another sync account connect starts', async () => {
  await showSyncConnectedLine()

  await fireEvent.press(screen.getByRole('button', { name: "Connect your church's sync account" }))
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

// phon#161
test('an outcome a finished sync account connect replaced does not come back when the person leaves the success line and returns', async () => {
  planningCenterAnswers('cancel')
  answerServer('POST', '/connect', { status: 204 })
  await startApp({ initialUrl: '/sign-in' })
  await fireEvent.press(await findSignInButton())
  const cancelled = (await screen.findByText('Sign-in was cancelled.')).props.children
  planningCenterAnswers('approve')

  await connectSyncAccountFromSignIn()

  const connected = (await screen.findByText(SYNC_CONNECTED_LINE)).props.children
  expect(screen.queryByText(cancelled)).toBeNull()

  await openSyncAccountScreen()
  await testRouter.back('/sign-in')

  expect(await findSignInButton()).toBeOnTheScreen()
  expect(screen.queryByText(connected)).toBeNull()
  expect(screen.queryByText(cancelled)).toBeNull()
  expect(announce.mock.calls).toEqual([[cancelled], [connected]])
})

test('an outcome with no success line stays when the person leaves the sign-in screen and returns', async () => {
  planningCenterAnswers('cancel')
  await startApp({ initialUrl: '/sign-in' })
  await fireEvent.press(await findSignInButton())
  const cancelled = (await screen.findByText('Sign-in was cancelled.')).props.children

  await openSyncAccountScreen()
  await testRouter.back('/sign-in')

  expect(await screen.findByText(cancelled)).toBeOnTheScreen()
  expect(announce.mock.calls).toEqual([[cancelled]])
})

// The person goes back while the server still answers the connect, and starts a sign-in.
test('a sign-in that ends after a slow sync account connect landed shows its outcome', async () => {
  planningCenterAnswers('approve')
  const connect = holdServer('POST', '/connect')
  const session = holdServer('POST', '/auth/session')
  await startApp({ initialUrl: '/sign-in' })
  await openSyncAccountScreen()
  // Not `fireEvent.press`, which settles only when the action does, after its held answer.
  await userEvent.press(screen.getByRole('button', { name: 'Connect the sync account' }))
  await waitFor(() => expect(connect.count).toBe(1))
  await testRouter.back('/sign-in')
  await userEvent.press(await findSignInButton())
  await waitFor(() => expect(session.count).toBe(1))

  await connect.answer(0, { status: 204 })
  const connected = (await screen.findByText(SYNC_CONNECTED_LINE)).props.children
  await session.answer(0, { status: 403, body: { problem: 'not-known' } })

  const line = await screen.findByText(/Phon does not know you for this church yet/)
  expect(announce.mock.calls).toEqual([[connected], [line.props.children]])
  expect(screen.queryByText(connected)).toBeNull()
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
