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
  storeSession,
  storeUrgentSetupSeen,
} from './fakes'
import { startApp } from './start-app'
import { findSignInButton } from './steps'
import { connectSyncAccountFromSignIn, SYNC_CONNECTED_LINE } from './sync-connect'

// What these tests cannot observe, and the Simulator walk that covers them: see `startApp`.
// Photo upload and image download bypass global `fetch` and are covered in
// `sdk-and-native-clients.test.tsx`.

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
  answerServer('POST', '/auth/email/code', { status: 204 })
  answerServer('POST', '/auth/email/session', {
    status: 200,
    body: {
      choiceToken: 'choice-1',
      people: [
        { personId: 'person-1', name: 'Ada Example' },
        { personId: 'person-2', name: 'Ada Example Senior' },
      ],
    },
  })
  answerServer('POST', '/auth/email/choice', { status: 200, body: { token: 'test-session' } })
  answerServer('POST', '/auth/session', { status: 200, body: { token: 'test-session' } })
  answerServer('POST', '/auth/connect', { status: 403, body: { problem: 'not-administrator' } })
  answerServer('POST', '/connect', { status: 204 })
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  answerServer('GET', '/channels/channel-1/messages', { status: 200, body: HISTORY })
  answerServer('GET', '/channels/channel-1/people', { status: 200, body: PEOPLE })
  answerServer('POST', '/me/sign-out', { status: 204 })

  // Before sign-in: connecting the sync account and the church, then an email code sign-in.
  planningCenterAnswers('approve')
  await startApp({ initialUrl: '/sign-in' })
  await connectSyncAccountFromSignIn()
  await screen.findByText(SYNC_CONNECTED_LINE)
  await fireEvent.press(await screen.findByRole('button', { name: 'Connect your church' }))
  await screen.findByText(
    'Only a Planning Center administrator of your church can connect it to Phon.',
  )
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign in with an email code' }))
  await fireEvent.press(await screen.findByRole('button', { name: 'Riverside Chapel' }))
  await fireEvent.changeText(await screen.findByLabelText('Email address'), 'ada@example.com')
  await fireEvent.press(screen.getByRole('button', { name: 'Send a code' }))
  await fireEvent.changeText(await screen.findByLabelText('Sign-in code'), '123456')
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }))
  await fireEvent.press(await screen.findByRole('button', { name: 'Ada Example' }))

  // Signed in: the channel list, a channel and its socket, then signing out.
  await fireEvent.press(await screen.findByRole('button', { name: 'Done' }))
  await fireEvent.press(await screen.findByText('Welcome'))
  await screen.findByRole('button', { name: 'Send' })
  await act(async () => router.back())
  await fireEvent.press(await screen.findByRole('button', { name: 'Settings' }))
  alertAnswers('Sign out')
  await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }))

  // Signed out: a Planning Center sign-in.
  await fireEvent.press(await findSignInButton())
  await screen.findByText('Welcome')

  expect(new Set(serverRequests.map((request) => request.route))).toEqual(
    new Set([
      'POST /connect',
      'POST /auth/connect',
      'GET /churches',
      'POST /auth/email/code',
      'POST /auth/email/session',
      'POST /auth/email/choice',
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

test('a 426 from a server call shows the update screen in place of every other screen', async () => {
  storeSession('test-session')
  answerServer('GET', '/me/oversight-notice', {
    status: 426,
    body: { problem: 'update-required' },
  })

  await startApp({ initialUrl: '/' })

  expect(await screen.findByRole('header', { name: 'Update Phon' })).toBeOnTheScreen()
  expect(screen.getByText('Update Phon from the App Store to keep using it.')).toBeOnTheScreen()
  expect(screen.queryByRole('button')).not.toBeOnTheScreen()
  expect(screen.queryByText('Before you start')).not.toBeOnTheScreen()
})

test('a 426 refusing the channel socket shows the update screen in place of the channel', async () => {
  const socket = installChannelSocket()
  storeSession('test-session')
  storeUrgentSetupSeen()
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  answerServer('GET', '/channels/channel-1/messages', { status: 200, body: HISTORY })
  answerServer('GET', '/channels/channel-1/people', { status: 200, body: PEOPLE })
  await startApp({ initialUrl: '/' })

  socket.refuseUpgrades('Received bad response code from server: 426.')
  await fireEvent.press(await screen.findByText('Welcome'))

  expect(await screen.findByRole('header', { name: 'Update Phon' })).toBeOnTheScreen()
  expect(screen.queryByRole('button', { name: 'Send' })).not.toBeOnTheScreen()
})
