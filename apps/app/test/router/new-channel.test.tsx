import type { Member, Person } from '@phon/api-types'
import { fireEvent, screen, waitFor } from 'expo-router/testing-library'
import { AccessibilityInfo, StyleSheet } from 'react-native'
import { saveSession } from '../../src/api/session'
import { markUrgentSetupSeen } from '../../src/urgent-setup'
import { answerServer, holdServer } from './fakes'
import { startApp } from './start-app'

// What these tests cannot observe, and the Simulator walk that covers them: see `startApp`. Jest
// lays nothing out, so whether the keyboard leaves the narrowed list in reach is for that walk too.

const announce = AccessibilityInfo.announceForAccessibility as jest.Mock

const ADMIN: Member = {
  personId: 'ana',
  name: 'Ana Example',
  role: 'admin',
  canCreate: ['open', 'private'],
  canAssignRoles: true,
  canReadOversight: true,
  canMarkUrgent: true,
  canManageBirthdates: true,
  canModerate: true,
}

const PEOPLE: Person[] = ['Ana', 'Bo', 'José', 'Rosa'].map((name) => ({
  personId: name.toLowerCase(),
  name: `${name} Example`,
  role: 'member',
}))

/** The people the picker shows, in order, each with whether they are picked. */
const rows = () =>
  screen
    .queryAllByRole('checkbox')
    .map((row) => [row.props.accessibilityLabel, row.props.accessibilityState.checked])

async function openPrivateChannel(people = PEOPLE): Promise<void> {
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: ADMIN })
  answerServer('GET', '/channels', { status: 200, body: { channels: [] } })
  answerServer('GET', '/people', { status: 200, body: { people } })
  await startApp({ initialUrl: '/new-channel' })
  await fireEvent.press(await screen.findByRole('radio', { name: /^Private/ }))
  await screen.findByRole('checkbox', { name: 'Bo Example' })
}

/** The kinds the screen offers, in order, each with whether it is the chosen one. */
const kinds = () =>
  screen
    .queryAllByRole('radio')
    .map((row) => [row.props.accessibilityLabel, row.props.accessibilityState.checked])

// phon#161
test('no kind shows before the member is read, then the first allowed one is chosen until the person picks', async () => {
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/channels', { status: 200, body: { channels: [] } })
  answerServer('GET', '/people', { status: 200, body: { people: PEOPLE } })
  const me = holdServer('GET', '/me')
  await startApp({ initialUrl: '/new-channel' })
  await screen.findByLabelText('Channel name')
  expect(kinds()).toEqual([])
  expect(screen.getByRole('button', { name: 'Create channel' })).toBeDisabled()

  await me.answer(0, { status: 200, body: ADMIN })
  const [open, invited] = kinds().map(([label]) => label)
  expect(kinds()).toEqual([
    [expect.stringMatching(/^Open/), true],
    [expect.stringMatching(/^Private/), false],
  ])
  expect(screen.getByRole('button', { name: 'Create channel' })).toBeEnabled()

  await fireEvent.press(screen.getByRole('radio', { name: invited }))
  await screen.findByRole('checkbox', { name: 'Bo Example' })
  await fireEvent.changeText(screen.getByLabelText('Channel name'), 'Welcome team')
  expect(kinds()).toEqual([
    [open, false],
    [invited, true],
  ])
})

// phon#129
test('a search narrows the people to its matches, then the others already picked, and changes no pick', async () => {
  await openPrivateChannel()
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Ana Example' }))
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Bo Example' }))

  const search = screen.getByLabelText('Search people')
  await fireEvent.changeText(search, 'jose')
  await waitFor(() =>
    expect(rows()).toEqual([
      ['José Example', false],
      ['Ana Example', true],
      ['Bo Example', true],
    ]),
  )

  await fireEvent.press(screen.getByRole('checkbox', { name: 'José Example' }))
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Bo Example' }))
  await fireEvent.changeText(search, '')
  await waitFor(() =>
    expect(rows()).toEqual([
      ['Ana Example', true],
      ['Bo Example', false],
      ['José Example', true],
      ['Rosa Example', false],
    ]),
  )
})

test('a search that matches no one says so, once to the screen reader, with the picked people in view', async () => {
  await openPrivateChannel()
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Ana Example' }))
  announce.mockClear()

  const search = screen.getByLabelText('Search people')
  await fireEvent.changeText(search, 'zed')
  const line = await screen.findByText(/No one matches/)
  await fireEvent.changeText(search, 'zedd')

  expect(rows()).toEqual([['Ana Example', true]])
  expect(announce.mock.calls).toEqual([[line.props.children]])
  await fireEvent.changeText(search, 'rosa')
  await waitFor(() => expect(screen.queryByText(/No one matches/)).toBeNull())
})

// phon#131. The tests above stand for a server that marks no one: there, everyone can be picked.
test('a person who cannot join a private channel is in the list, but cannot be picked, and the row says why', async () => {
  await openPrivateChannel([
    ...PEOPLE,
    { personId: 'tess', name: 'Tess Example', role: 'member', cannotJoinPrivate: true },
  ])

  const tess = screen.getByRole('checkbox', { name: /^Tess Example, .*can't join/ })
  expect(tess).toBeDisabled()
  await fireEvent.press(tess)
  await fireEvent.press(screen.getByRole('checkbox', { name: 'Bo Example' }))
  await fireEvent.changeText(screen.getByLabelText('Search people'), 'example')

  expect(rows().filter(([, checked]) => checked)).toEqual([['Bo Example', true]])
  expect(screen.getByRole('checkbox', { name: 'Bo Example' })).toBeEnabled()
})

// A page shorter than this cannot scroll the search to its top, and the people it leaves then sit
// under the keyboard. Jest lays nothing out, so the heights here are given.
test('the page is long enough to bring the search to its top, however few people it leaves', async () => {
  await openPrivateChannel()
  const layout = (y: number, height: number) => ({
    nativeEvent: { layout: { x: 0, y, width: 390, height } },
  })
  // Each event goes to the nearest view around the text that asks for its layout.
  await fireEvent(screen.getByText('Name'), 'layout', layout(0, 742))
  await fireEvent(screen.getByText(/^Members/), 'layout', layout(350, 250))

  let page = screen.getByText('Name')
  while (page.parent !== null && page.type !== 'RCTScrollView') page = page.parent
  const content = StyleSheet.flatten(page.props.contentContainerStyle)
  expect(content.minHeight).toBe(350 + 742)
})

test('a role the server refuses for a person under 18 or of no birthdate says so on the roles screen', async () => {
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', '/me/oversight-notice', { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: ADMIN })
  answerServer('GET', '/channels', { status: 200, body: { channels: [] } })
  answerServer('GET', '/people', { status: 200, body: { people: PEOPLE } })
  answerServer('PUT', '/people/bo/role', { status: 400 })
  await startApp({ initialUrl: '/roles' })

  await fireEvent.press(await screen.findByLabelText('Admin for Bo Example'))

  await screen.findByText(/^Under 18 or no birthdate on file/)
})
