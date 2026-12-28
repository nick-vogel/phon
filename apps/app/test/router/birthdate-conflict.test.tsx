import { router } from 'expo-router'
import { fireEvent, screen, waitFor } from 'expo-router/testing-library'
import { act } from 'react'
import { answerServer, serverRequests } from './fakes'
import { MEMBER, signIn } from './signed-in'
import { startApp } from './start-app'
import { findSignInButton } from './steps'

// What these tests cannot observe, and the Simulator walk that covers them: see `startApp`.

const NONE_ON_FILE = {
  status: 200,
  body: { birthdate: null, pendingBirthdate: null, ageGroup: 'minor' },
}

async function typeTheDate(year = '2010') {
  await fireEvent.changeText(screen.getByLabelText('Month'), '06')
  await fireEvent.changeText(screen.getByLabelText('Day'), '15')
  await fireEvent.changeText(screen.getByLabelText('Year'), year)
}

/** Opens the birthdate screen and types a date that the server will refuse with a conflict. */
async function openWithARefusedDate() {
  await signIn()
  answerServer('GET', '/me/birthdate', NONE_ON_FILE)
  answerServer('PUT', '/me/birthdate', { status: 409 })
  await startApp({ initialUrl: '/birthdate' })
  await screen.findByRole('header', { name: 'Your birthdate' })
  await typeTheDate()
}

test('on a 409 conflict, the birthdate screen reloads the date on file and shows the conflict notice', async () => {
  await openWithARefusedDate()
  answerServer('GET', '/me/birthdate', {
    status: 200,
    body: { birthdate: '1980-05-02', pendingBirthdate: null, ageGroup: 'adult' },
  })
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }))

  expect(await screen.findByText('May 2, 1980')).toBeOnTheScreen()
  const saved = serverRequests.find(({ route }) => route === 'PUT /me/birthdate')
  expect(saved?.body).toEqual({ birthdate: '2010-06-15' })
  expect(screen.getByText('Your church already has a birthdate for you.')).toBeOnTheScreen()
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
})

test('on a 409 conflict whose stored date ended the session, the birthdate screen signs out', async () => {
  await openWithARefusedDate()
  answerServer('GET', '/me/birthdate', { status: 401 })
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }))

  expect(await findSignInButton()).toBeOnTheScreen()
})

test('on a 409 conflict during approval, the admin sees Planning Center already holds a birthdate and the dropped request disappears', async () => {
  await signIn()
  answerServer('GET', '/birthdate-requests', {
    status: 200,
    body: {
      requests: [
        {
          personId: 'oli',
          name: 'Oli Reyes',
          birthdate: '1999-05-05',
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

test.each([
  { choice: 'Approve', route: ['POST', '/birthdate-requests/oli/approval'] as const },
  { choice: 'Decline', route: ['DELETE', '/birthdate-requests/oli'] as const },
])(
  '$choice on a birthdate the person has changed since shows the new one and says so',
  async ({ choice, route: [method, path] }) => {
    const waiting = (birthdate: string) => ({
      status: 200,
      body: { requests: [{ personId: 'oli', name: 'Oli Reyes', birthdate }] },
    })
    await signIn()
    answerServer('GET', '/birthdate-requests', waiting('1999-05-05'))
    answerServer(method, path, { status: 409, body: { problem: 'birthdate-changed' } })

    await startApp({ initialUrl: '/birthdate-requests' })
    const button = await screen.findByLabelText(`${choice} Oli Reyes's birthdate`)
    answerServer('GET', '/birthdate-requests', waiting('2001-07-09'))
    await fireEvent.press(button)

    expect(await screen.findByText('Entered 2001-07-09')).toBeOnTheScreen()
    expect(
      screen.getByText('Oli Reyes entered a different birthdate. Check the new one below.'),
    ).toBeOnTheScreen()
    const sent = serverRequests.find(({ route }) => route === `${method} ${path}`)
    expect(sent?.body).toEqual({ birthdate: '1999-05-05' })
  },
)

test('on a 409 conflict, the birthdate screen refreshes member and channel caches even when reloading the birthdate fails', async () => {
  await signIn()
  answerServer('GET', '/me/birthdate', NONE_ON_FILE)
  answerServer('PUT', '/me/birthdate', { status: 409 })

  await startApp({ initialUrl: '/' })
  await screen.findByText('Welcome')
  await act(async () => router.push('/birthdate'))
  await screen.findByRole('header', { name: 'Your birthdate' })

  const count = (route: string) => serverRequests.filter((r) => r.route === route).length
  const meBefore = count('GET /me')
  const channelsBefore = count('GET /channels')

  await typeTheDate()
  answerServer('GET', '/me/birthdate', { status: 500 })
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }))

  expect(await screen.findByText('Your church already has a birthdate for you.')).toBeOnTheScreen()
  await waitFor(() => {
    expect(count('GET /me')).toBe(meBefore + 1)
    expect(count('GET /channels')).toBe(channelsBefore + 1)
  })
})

test('on a 409 conflict whose reload answers 404, the birthdate screen shows the signed-out page and OK clears the session', async () => {
  await openWithARefusedDate()
  answerServer('GET', '/me/birthdate', { status: 404 })
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }))

  expect(await screen.findByRole('button', { name: 'OK' })).toBeOnTheScreen()
  expect(screen.getByText('Your church already has a birthdate for you.')).toBeOnTheScreen()
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()

  await fireEvent.press(screen.getByRole('button', { name: 'OK' }))
  expect(await findSignInButton()).toBeOnTheScreen()
})

test('an admin who enters a birthdate under 18 no longer sees the admin rows in Settings', async () => {
  await signIn({ me: { ...MEMBER, role: 'admin', canAssignRoles: true } })
  answerServer('GET', '/me/birthdate', NONE_ON_FILE)
  answerServer('PUT', '/me/birthdate', {
    status: 200,
    body: { birthdate: '2010-06-15', pendingBirthdate: null, ageGroup: 'minor' },
  })

  await startApp({ initialUrl: '/settings' })
  expect(await screen.findByText('Roles')).toBeOnTheScreen()
  await act(async () => router.push('/birthdate'))
  await screen.findByRole('header', { name: 'Your birthdate' })
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  await typeTheDate()
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('June 15, 2010')).toBeOnTheScreen()
  await act(async () => router.back())

  await waitFor(() => expect(screen.queryByText('Roles')).toBeNull())
})

test('entering a birthdate under 13 keeps the signed-out page up until OK, and asks the server nothing more', async () => {
  await signIn()
  answerServer('GET', '/me/birthdate', NONE_ON_FILE)
  answerServer('PUT', '/me/birthdate', {
    status: 200,
    body: { birthdate: '2016-06-15', pendingBirthdate: null, ageGroup: 'under-13' },
  })

  await startApp({ initialUrl: '/' })
  await screen.findByText('Welcome')
  await act(async () => router.push('/birthdate'))
  await screen.findByRole('header', { name: 'Your birthdate' })
  answerServer('GET', '/me', { status: 401 })
  answerServer('GET', '/channels', { status: 401 })
  await typeTheDate('2016')
  const asked = serverRequests.length
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }))

  expect(await screen.findByRole('button', { name: 'OK' })).toBeOnTheScreen()
  await act(async () => {})
  expect(serverRequests.slice(asked).map((r) => r.route)).toEqual(['PUT /me/birthdate'])
})
