import type { ChannelHistory, ChannelList, ChannelPeople, Member } from '@phon/api-types'
import { router } from 'expo-router'
import { fireEvent, screen } from 'expo-router/testing-library'
import { act } from 'react'
import { installChannelSocket } from './channel-socket'
import {
  APP_VERSION,
  alertAnswers,
  answerServer,
  planningCenterAnswers,
  serverRequests,
} from './fakes'
import { startApp } from './start-app'
import { findSignInButton } from './steps'

// What this test cannot observe, and the Simulator walk that covers it: see `startApp`. Nor can it
// see a photo upload, which goes through `expo/fetch`, or an image download, which goes through
// expo-file-system: both send `appVersionHeader()` as the calls here do, and the Simulator demo of
// phon#46 covers the app against a Worker that refuses it.

const MEMBER: Member = {
  personId: 'person-1',
  name: 'Ada Example',
  role: 'member',
  canCreate: [],
  canAssignRoles: false,
  canReadOversight: false,
  canMarkUrgent: false,
  canManageBirthdates: false,
  canModerate: false,
}

const CHANNELS: ChannelList = {
  channels: [{ id: 'channel-1', name: 'Welcome', kind: 'open', canPost: true }],
}

const HISTORY: ChannelHistory = { messages: [], authors: [] }

const PEOPLE: ChannelPeople = { people: [] }

test('every request to the server and every socket upgrade carries the app version', async () => {
  const socket = installChannelSocket()
  answerServer('GET', '/churches', {
    status: 200,
    body: { churches: [{ churchId: 'church-1', name: 'Riverside Chapel' }] },
  })
  answerServer('POST', '/auth/session', { status: 200, body: { token: 'test-session' } })
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  answerServer('GET', '/channels/channel-1/messages', { status: 200, body: HISTORY })
  answerServer('GET', '/channels/channel-1/people', { status: 200, body: PEOPLE })
  answerServer('POST', '/me/sign-out', { status: 204 })

  // Before sign-in: the email code sign-in's church list, then a Planning Center sign-in.
  await startApp({ initialUrl: '/sign-in' })
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign in with an email code' }))
  await screen.findByRole('button', { name: 'Riverside Chapel' })
  await act(async () => router.back())
  planningCenterAnswers('approve')
  await fireEvent.press(await findSignInButton())

  // Signed in: the channel list, a channel and its socket, then signing out.
  await fireEvent.press(await screen.findByRole('button', { name: 'Done' }))
  await fireEvent.press(await screen.findByText('Welcome'))
  await screen.findByRole('button', { name: 'Send' })
  await act(async () => router.back())
  await fireEvent.press(await screen.findByRole('button', { name: 'Settings' }))
  alertAnswers('Sign out')
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }))
  await findSignInButton()

  expect(new Set(serverRequests.map((request) => request.route))).toEqual(
    new Set([
      'GET /churches',
      'POST /auth/session',
      'GET /me/oversight-notice',
      'GET /me',
      'GET /channels',
      'GET /channels/channel-1/messages',
      'GET /channels/channel-1/people',
      'POST /me/sign-out',
    ]),
  )
  for (const request of serverRequests) {
    expect([request.route, request.headers.get('Phon-App-Version')]).toEqual([
      request.route,
      APP_VERSION,
    ])
  }
  expect(socket.upgradeHeaders).not.toHaveLength(0)
  for (const headers of socket.upgradeHeaders) {
    expect(headers['Phon-App-Version']).toBe(APP_VERSION)
  }
})
