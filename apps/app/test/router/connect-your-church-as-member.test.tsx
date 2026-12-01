import type { ChannelList, Member } from '@phon/api-types'
import { fireEvent, screen } from 'expo-router/testing-library'
import { alertAnswers, answerServer, planningCenterAnswers } from './fakes'
import { startApp } from './start-app'
import { findSignInButton } from './steps'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`.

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

// The same person once `POST /auth/connect` has made them the church's admin.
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
