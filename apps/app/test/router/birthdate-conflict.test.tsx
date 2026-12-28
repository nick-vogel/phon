import type { ChannelList, Member } from '@phon/api-types'
import { router } from 'expo-router'
import { fireEvent, screen, waitFor } from 'expo-router/testing-library'
import { act } from 'react'
import { saveSession } from '../../src/api/session'
import { markUrgentSetupSeen } from '../../src/urgent-setup'
import { answerServer, serverRequests } from './fakes'
import { startApp } from './start-app'
import { findSignInButton } from './steps'

const MEMBER: Member = {
  personId: 'oli',
  name: 'Oli Reyes',
  role: 'chat-admin',
  canCreate: [],
  canAssignRoles: false,
  canReadOversight: false,
  canMarkUrgent: false,
  canManageBirthdates: false,
  canModerate: true,
}

const CHANNELS: ChannelList = {
  channels: [{ id: 'announcements', name: 'announcements', kind: 'announcements', canPost: true }],
}

// What these tests cannot observe, and the Simulator walk that covers them: see `startApp`.

async function signInReady() {
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
}

test('on a 409 conflict, the birthdate screen reloads the date on file and shows the conflict notice', async () => {
  await signInReady()
  answerServer('GET', '/me/birthdate', {
    status: 200,
    body: { birthdate: null, pendingBirthdate: null, ageGroup: 'minor' },
  })
  answerServer('PUT', '/me/birthdate', { status: 409 })

  await startApp({ initialUrl: '/birthdate' })
  await screen.findByRole('header', { name: 'Your birthdate' })

  await fireEvent.changeText(screen.getByLabelText('Month'), '06')
  await fireEvent.changeText(screen.getByLabelText('Day'), '15')
  await fireEvent.changeText(screen.getByLabelText('Year'), '2010')
  answerServer('GET', '/me/birthdate', {
    status: 200,
    body: { birthdate: '1980-05-02', pendingBirthdate: null, ageGroup: 'adult' },
  })
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }))

  expect(await screen.findByText('May 2, 1980')).toBeOnTheScreen()
  expect(screen.getByText('Your church already has a birthdate for you.')).toBeOnTheScreen()
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
})

test('on a 409 conflict whose stored date ended the session, the birthdate screen signs out', async () => {
  await signInReady()
  answerServer('GET', '/me/birthdate', {
    status: 200,
    body: { birthdate: null, pendingBirthdate: null, ageGroup: 'minor' },
  })
  answerServer('PUT', '/me/birthdate', { status: 409 })

  await startApp({ initialUrl: '/birthdate' })
  await screen.findByRole('header', { name: 'Your birthdate' })

  await fireEvent.changeText(screen.getByLabelText('Month'), '06')
  await fireEvent.changeText(screen.getByLabelText('Day'), '15')
  await fireEvent.changeText(screen.getByLabelText('Year'), '2010')
  answerServer('GET', '/me/birthdate', { status: 401 })
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }))

  expect(await findSignInButton()).toBeOnTheScreen()
})

test('on a 409 conflict during approval, the admin sees Planning Center already holds a birthdate and the dropped request disappears', async () => {
  await signInReady()
  answerServer('GET', '/birthdate-requests', {
    status: 200,
    body: {
      requests: [
        {
          personId: 'oli',
          name: 'Oli Reyes',
          birthdate: '1999-05-05',
          requestedAt: '2026-12-23T10:00:00Z',
        },
      ],
    },
  })
  answerServer('POST', '/birthdate-requests/oli/approval', { status: 409 })

  await startApp({ initialUrl: '/birthdate-requests' })
  const approve = await screen.findByLabelText("Approve Oli Reyes's birthdate")

  answerServer('GET', '/birthdate-requests', { status: 200, body: { requests: [] } })
  await fireEvent.press(approve)

  expect(
    await screen.findByText('Planning Center already has a birthdate for Oli Reyes.'),
  ).toBeOnTheScreen()
  expect(screen.getByText('No birthdates are waiting for approval.')).toBeOnTheScreen()
  expect(screen.queryByText('Oli Reyes')).toBeNull()
})

test('on a 409 conflict, the birthdate screen refreshes member and channel caches even when reloading the birthdate fails', async () => {
  await signInReady()
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  answerServer('GET', '/me/birthdate', {
    status: 200,
    body: { birthdate: null, pendingBirthdate: null, ageGroup: 'minor' },
  })
  answerServer('PUT', '/me/birthdate', { status: 409 })

  await startApp({ initialUrl: '/' })
  await screen.findByText('announcements')
  await act(async () => router.push('/birthdate'))
  await screen.findByRole('header', { name: 'Your birthdate' })

  const count = (route: string) => serverRequests.filter((r) => r.route === route).length
  const meBefore = count('GET /me')
  const channelsBefore = count('GET /channels')

  await fireEvent.changeText(screen.getByLabelText('Month'), '06')
  await fireEvent.changeText(screen.getByLabelText('Day'), '15')
  await fireEvent.changeText(screen.getByLabelText('Year'), '2010')
  answerServer('GET', '/me/birthdate', { status: 500 })
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }))

  expect(await screen.findByText('Your church already has a birthdate for you.')).toBeOnTheScreen()
  await waitFor(() => {
    expect(count('GET /me')).toBe(meBefore + 1)
    expect(count('GET /channels')).toBe(channelsBefore + 1)
  })
})

test('on a 409 conflict whose reload answers 404, the birthdate screen shows the signed-out page and OK clears the session', async () => {
  await signInReady()
  answerServer('GET', '/me/birthdate', {
    status: 200,
    body: { birthdate: null, pendingBirthdate: null, ageGroup: 'minor' },
  })
  answerServer('PUT', '/me/birthdate', { status: 409 })

  await startApp({ initialUrl: '/birthdate' })
  await screen.findByRole('header', { name: 'Your birthdate' })

  await fireEvent.changeText(screen.getByLabelText('Month'), '06')
  await fireEvent.changeText(screen.getByLabelText('Day'), '15')
  await fireEvent.changeText(screen.getByLabelText('Year'), '2010')
  answerServer('GET', '/me/birthdate', { status: 404 })
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }))

  expect(await screen.findByRole('button', { name: 'OK' })).toBeOnTheScreen()
  expect(screen.getByText('Your church already has a birthdate for you.')).toBeOnTheScreen()
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()

  await fireEvent.press(screen.getByRole('button', { name: 'OK' }))
  expect(await findSignInButton()).toBeOnTheScreen()
})

test('an admin who enters a birthdate under 18 no longer sees the admin rows in Settings', async () => {
  await signInReady()
  const admin: Member = { ...MEMBER, role: 'admin', canAssignRoles: true }
  answerServer('GET', '/me', { status: 200, body: admin })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  answerServer('GET', '/me/birthdate', {
    status: 200,
    body: { birthdate: null, pendingBirthdate: null, ageGroup: 'minor' },
  })
  answerServer('PUT', '/me/birthdate', {
    status: 200,
    body: { birthdate: '2010-06-15', pendingBirthdate: null, ageGroup: 'minor' },
  })

  await startApp({ initialUrl: '/settings' })
  expect(await screen.findByText('Roles')).toBeOnTheScreen()
  await act(async () => router.push('/birthdate'))
  await screen.findByRole('header', { name: 'Your birthdate' })
  answerServer('GET', '/me', {
    status: 200,
    body: { ...MEMBER, role: 'member', canModerate: false },
  })
  await fireEvent.changeText(screen.getByLabelText('Month'), '06')
  await fireEvent.changeText(screen.getByLabelText('Day'), '15')
  await fireEvent.changeText(screen.getByLabelText('Year'), '2010')
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('June 15, 2010')).toBeOnTheScreen()
  await act(async () => router.back())

  await waitFor(() => expect(screen.queryByText('Roles')).toBeNull())
})

test('entering a birthdate under 13 keeps the signed-out page up until OK, and asks the server nothing more', async () => {
  await signInReady()
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  answerServer('GET', '/me/birthdate', {
    status: 200,
    body: { birthdate: null, pendingBirthdate: null, ageGroup: 'minor' },
  })
  answerServer('PUT', '/me/birthdate', {
    status: 200,
    body: { birthdate: '2016-06-15', pendingBirthdate: null, ageGroup: 'under-13' },
  })

  await startApp({ initialUrl: '/' })
  await screen.findByText('announcements')
  await act(async () => router.push('/birthdate'))
  await screen.findByRole('header', { name: 'Your birthdate' })
  answerServer('GET', '/me', { status: 401 })
  answerServer('GET', '/channels', { status: 401 })
  await fireEvent.changeText(screen.getByLabelText('Month'), '06')
  await fireEvent.changeText(screen.getByLabelText('Day'), '15')
  await fireEvent.changeText(screen.getByLabelText('Year'), '2016')
  const asked = serverRequests.length
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }))

  expect(await screen.findByRole('button', { name: 'OK' })).toBeOnTheScreen()
  await act(async () => {})
  expect(serverRequests.slice(asked).map((r) => r.route)).toEqual(['PUT /me/birthdate'])
})
