import type { ChannelList, Member } from '@phon/api-types'
import { fireEvent, screen, testRouter } from 'expo-router/testing-library'
import { act } from 'react'
import { AppState } from 'react-native'
import { saveSession } from '../../src/api/session'
import { markUrgentSetupSeen } from '../../src/urgent-setup'
import { installChannelSocket } from './channel-socket'
import { answerServer, holdServer, planningCenterAnswers } from './fakes'
import { startApp } from './start-app'
import { findSignInButton } from './steps'

// The launch and the channel list on a network that never answers, or that fails for a while
// (phon#98, phon#100). What these tests cannot observe, and the Simulator walk that covers them:
// see `startApp`. Jest draws no native launch screen, so a frame with nothing in it stands for it.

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
const NOTICE_PATH = '/me/oversight-notice'
const LIST_FAILED = 'Channels could not be loaded. Pull down to try again.'
const failure = { status: 500, body: { error: 'transient' } }

/** Passes the time limit of a request the launch waits for. */
async function waitOutTheLimit() {
  await act(async () => {
    jest.advanceTimersByTime(10_000)
  })
}

test('phon#98: a launch whose notice request never answers gives way to a screen the member can act on', async () => {
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  holdServer('GET', NOTICE_PATH)
  holdServer('PUT', NOTICE_PATH)
  await startApp({ initialUrl: '/' })

  await waitOutTheLimit()

  await fireEvent.press(await screen.findByRole('button', { name: 'I understand' }))
  await waitOutTheLimit()
  expect(await screen.findByText('That did not go through. Please try again.')).toBeOnTheScreen()

  answerServer('PUT', NOTICE_PATH, { status: 204 })
  await fireEvent.press(screen.getByRole('button', { name: 'I understand' }))
  expect(await screen.findByRole('button', { name: /^Welcome/ })).toBeOnTheScreen()
})

test('phon#98: a sign-in after launch shows that the channels are loading while the notice request waits', async () => {
  await markUrgentSetupSeen()
  answerServer('POST', '/auth/session', { status: 200, body: { token: 'test-session' } })
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  const notice = holdServer('GET', NOTICE_PATH)
  planningCenterAnswers('approve')
  await startApp({ initialUrl: '/sign-in' })

  await fireEvent.press(await findSignInButton())

  expect(await screen.findByText('Loading channels')).toBeOnTheScreen()
  await notice.answer(0, { status: 200, body: { seen: true } })
  expect(await screen.findByRole('button', { name: /^Welcome/ })).toBeOnTheScreen()
})

test('phon#100: a list that loaded stays through a reload that fails under a channel', async () => {
  // React Native's Jest preset mocks `AppState`, so the listeners the app gave it are here.
  const listening = AppState.addEventListener as jest.Mock
  listening.mockClear()
  installChannelSocket()
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', NOTICE_PATH, { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  await startApp({ initialUrl: '/' })
  await fireEvent.press(await screen.findByRole('button', { name: /^Welcome/ }))
  await screen.findByRole('button', { name: 'Send' })

  answerServer('GET', '/channels', failure)
  await act(async () => {
    for (const [event, listener] of listening.mock.calls) if (event === 'change') listener('active')
  })
  holdServer('GET', '/channels')
  await testRouter.back('/')

  expect(await screen.findByRole('button', { name: /^Welcome/ })).toBeOnTheScreen()
  expect(screen.queryByText(LIST_FAILED)).toBeNull()
})

test('phon#100: a pull that fails says so above the list, until a load lands', async () => {
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', NOTICE_PATH, { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  await startApp({ initialUrl: '/' })
  await screen.findByRole('button', { name: /^Welcome/ })
  const pull = () => {
    const [list] = screen.container.queryAll((element) => element.type === 'RCTScrollView')
    return act(async () => list?.props.refreshControl.props.onRefresh())
  }

  answerServer('GET', '/channels', failure)
  await pull()

  expect(screen.getByText(LIST_FAILED)).toBeOnTheScreen()
  expect(screen.getByRole('button', { name: /^Welcome/ })).toBeOnTheScreen()
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  await pull()
  expect(screen.queryByText(LIST_FAILED)).toBeNull()
  expect(screen.getByRole('button', { name: /^Welcome/ })).toBeOnTheScreen()
})

test('phon#100: a pull that another load overtook still says that the list could not be loaded', async () => {
  // React Native's Jest preset mocks `AppState`, so the listeners the app gave it are here.
  const listening = AppState.addEventListener as jest.Mock
  listening.mockClear()
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', NOTICE_PATH, { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  await startApp({ initialUrl: '/' })
  await screen.findByRole('button', { name: /^Welcome/ })
  const lists = holdServer('GET', '/channels')

  await act(async () => {
    const [list] = screen.container.queryAll((element) => element.type === 'RCTScrollView')
    list?.props.refreshControl.props.onRefresh()
  })
  await act(async () => {
    for (const [event, listener] of listening.mock.calls) if (event === 'change') listener('active')
  })
  expect(lists.count).toBe(2)
  await lists.answer(0, failure)
  await lists.answer(1, failure)

  expect(await screen.findByText(LIST_FAILED)).toBeOnTheScreen()
  expect(screen.getByRole('button', { name: /^Welcome/ })).toBeOnTheScreen()
})

test('phon#100: a list that never loaded still shows its error', async () => {
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', NOTICE_PATH, { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', failure)
  await startApp({ initialUrl: '/' })

  expect(await screen.findByText(LIST_FAILED)).toBeOnTheScreen()
})
