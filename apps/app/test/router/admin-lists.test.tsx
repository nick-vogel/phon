import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library'
import { AppState } from 'react-native'
import { member } from '../fixtures'
import { answerServer, holdServer, receivePush, serverRequests } from './fakes'
import { signIn } from './signed-in'
import { startApp } from './start-app'

// The lists an admin works through (`useAdminList`), which someone else can add to at any time.

const REQUEST = { personId: 'person-2', name: 'Oli Marsh', birthdate: '1990-06-15' }
const answer = (...requests: object[]) => ({ status: 200, body: { requests } })

let listen: jest.SpyInstance
const appGoes = (state: 'background' | 'active') =>
  act(async () => {
    for (const [event, heard] of listen.mock.calls) if (event === 'change') heard(state)
  })
const reads = (route: string) =>
  serverRequests.filter((request) => request.route === `GET ${route}`).length

beforeEach(async () => {
  listen = jest.spyOn(AppState, 'addEventListener')
  listen.mockClear()
  await signIn({
    me: member({ canModerate: true, canManageBirthdates: true, canAssignRoles: true }),
  })
})

test.each([
  ['/birthdate-requests', '/birthdate-requests', { requests: [] }],
  ['/reports', '/reports', { reports: [] }],
  ['/roles', '/people', { people: [] }],
])(
  '%s is read again when the app comes to the front and when a push arrives',
  async (screenPath, route, body) => {
    answerServer('GET', route, { status: 200, body })
    await startApp({ initialUrl: screenPath })
    await waitFor(() => expect(reads(route)).toBe(1))

    await appGoes('background')
    await appGoes('active')
    expect(reads(route)).toBe(2)

    await receivePush()
    expect(reads(route)).toBe(3)
  },
)

test('a list that loaded stays when a read nobody asked for fails, and one the admin asked for tells it', async () => {
  answerServer('GET', '/birthdate-requests', answer(REQUEST))
  await startApp({ initialUrl: '/birthdate-requests' })
  await screen.findByText('Oli Marsh')

  answerServer('GET', '/birthdate-requests', { status: 500 })
  await receivePush()
  expect(screen.getByText('Oli Marsh')).toBeOnTheScreen()

  answerServer('POST', '/birthdate-requests/person-2/approval', { status: 204 })
  await fireEvent.press(screen.getByRole('button', { name: "Approve Oli Marsh's birthdate" }))
  await waitFor(() => expect(screen.queryByText('Oli Marsh')).toBeNull())
})

test('a slow older read does not bring back a request the admin has approved', async () => {
  answerServer('GET', '/birthdate-requests', answer(REQUEST))
  await startApp({ initialUrl: '/birthdate-requests' })
  await screen.findByText('Oli Marsh')
  const older = holdServer('GET', '/birthdate-requests')
  await receivePush()

  answerServer('GET', '/birthdate-requests', answer())
  answerServer('POST', '/birthdate-requests/person-2/approval', { status: 204 })
  await fireEvent.press(screen.getByRole('button', { name: "Approve Oli Marsh's birthdate" }))
  await waitFor(() => expect(screen.queryByText('Oli Marsh')).toBeNull())

  await older.answer(0, answer(REQUEST))

  expect(screen.queryByText('Oli Marsh')).toBeNull()
})
