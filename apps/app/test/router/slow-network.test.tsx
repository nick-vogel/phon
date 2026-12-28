import type { ChannelList, Member, Report } from '@phon/api-types'
import { fireEvent, screen, testRouter } from 'expo-router/testing-library'
import { act } from 'react'
import { AccessibilityInfo, AppState, type AppStateStatus } from 'react-native'
import { saveSession } from '../../src/api/session'
import { markUrgentSetupSeen } from '../../src/urgent-setup'
import { installChannelSocket } from './channel-socket'
import { answerServer, holdServer, planningCenterAnswers } from './fakes'
import { startApp } from './start-app'
import { findSignInButton } from './steps'

// The launch, the channel list, the Reports screen and a birthdate conflict on a network that never
// answers, or that fails for a while (phon#98, phon#100, phon#118), and what the screen reader is
// handed there (phon#159). What these tests cannot observe, and the Simulator walk that covers them:
// see `startApp`. Jest draws no native launch screen, so a frame with nothing in it stands for it,
// and its preset mocks `AccessibilityInfo`, so VoiceOver and TalkBack are for that walk too.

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

const announce = AccessibilityInfo.announceForAccessibility as jest.Mock

beforeEach(() => {
  announce.mockClear()
})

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

// phon#159
test('the screen reader is handed the oversight notice failure each time it appears', async () => {
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', NOTICE_PATH, { status: 200, body: { seen: false } })
  answerServer('PUT', NOTICE_PATH, failure)
  await startApp({ initialUrl: '/' })
  const understand = await screen.findByRole('button', { name: 'I understand' })
  expect(announce).not.toHaveBeenCalled()

  await fireEvent.press(understand)
  const failed = (await screen.findByText(/did not go through/)).props.children
  expect(announce.mock.calls).toEqual([[failed]])

  // The line goes while the answer is on its way, so the same words again are a new answer.
  const retry = holdServer('PUT', NOTICE_PATH)
  await fireEvent.press(screen.getByRole('button', { name: 'I understand' }))
  expect(screen.queryByText(failed)).toBeNull()
  expect(announce.mock.calls).toEqual([[failed]])
  await retry.answer(0, failure)
  expect(screen.getByText(failed)).toBeOnTheScreen()
  expect(announce.mock.calls).toEqual([[failed], [failed]])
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

// phon#159
test('the screen reader is handed the failed pull when its line appears, and nothing while it stays or goes', async () => {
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
  expect(announce).not.toHaveBeenCalled()

  answerServer('GET', '/channels', failure)
  await pull()
  const failed = screen.getByText(LIST_FAILED).props.children
  expect(announce.mock.calls).toEqual([[failed]])
  await pull()
  expect(announce.mock.calls).toEqual([[failed]])

  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  await pull()
  expect(screen.queryByText(failed)).toBeNull()
  expect(announce.mock.calls).toEqual([[failed]])

  answerServer('GET', '/channels', failure)
  await pull()
  expect(screen.getByText(failed)).toBeOnTheScreen()
  expect(announce.mock.calls).toEqual([[failed], [failed]])
})

// phon#159. The list stays mounted under the channel.
test('a pull that fails once the member has opened a channel is not spoken over it, and the next pull is', async () => {
  installChannelSocket()
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', NOTICE_PATH, { status: 200, body: { seen: true } })
  answerServer('GET', '/me', { status: 200, body: MEMBER })
  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  await startApp({ initialUrl: '/' })
  await screen.findByRole('button', { name: /^Welcome/ })
  const pull = () => {
    const [list] = screen.container.queryAll((element) => element.type === 'RCTScrollView')
    return act(async () => {
      list?.props.refreshControl.props.onRefresh()
    })
  }

  const lists = holdServer('GET', '/channels')
  await pull()
  await fireEvent.press(screen.getByRole('button', { name: /^Welcome/ }))
  await screen.findByRole('button', { name: 'Send' })
  expect(lists.count).toBe(1)
  await lists.answer(0, failure)
  expect(announce).not.toHaveBeenCalled()

  answerServer('GET', '/channels', { status: 200, body: CHANNELS })
  await testRouter.back('/')
  await screen.findByRole('button', { name: /^Welcome/ })
  answerServer('GET', '/channels', failure)
  await pull()
  expect(announce.mock.calls).toEqual([[LIST_FAILED]])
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

// phon#159. The line is under the form while the reload waits, and under the date on file after it.
test('the screen reader is handed a birthdate conflict once, though its line moves when a slow reload lands', async () => {
  await saveSession('test-session')
  await markUrgentSetupSeen()
  answerServer('GET', NOTICE_PATH, { status: 200, body: { seen: true } })
  answerServer('GET', '/me/birthdate', {
    status: 200,
    body: { birthdate: null, pendingBirthdate: null, ageGroup: 'minor' },
  })
  answerServer('PUT', '/me/birthdate', { status: 409 })
  await startApp({ initialUrl: '/birthdate' })
  await fireEvent.changeText(await screen.findByLabelText('Month'), '06')
  await fireEvent.changeText(screen.getByLabelText('Day'), '15')
  await fireEvent.changeText(screen.getByLabelText('Year'), '2010')
  const reload = holdServer('GET', '/me/birthdate')

  await fireEvent.press(screen.getByRole('button', { name: 'Save' }))
  const conflict = (await screen.findByText(/already has a birthdate/)).props.children
  expect(announce.mock.calls).toEqual([[conflict]])
  await reload.answer(0, {
    status: 200,
    body: { birthdate: '1980-05-02', pendingBirthdate: null, ageGroup: 'adult' },
  })

  expect(await screen.findByText('May 2, 1980')).toBeOnTheScreen()
  expect(screen.getByText(conflict)).toBeOnTheScreen()
  expect(announce.mock.calls).toEqual([[conflict]])
})

describe('phon#118: the Reports screen', () => {
  const REPORTS_FAILED = 'Reports could not be loaded. Pull down to try again.'
  const REFUSED = 'Only admins and chat admins can see reports.'

  function report(reportId: string, channelName: string): Report {
    return {
      reportId,
      channelId: `channel-${reportId}`,
      channelName,
      reporterId: 'person-2',
      reporterName: 'Bea Example',
      reportedAt: '2026-12-01T09:01:00.000Z',
      authorId: 'person-3',
      authorName: 'Cy Example',
      message: null,
    }
  }
  const welcome = report('1', 'Welcome')
  const kitchen = report('2', 'Kitchen')
  const answerReports = (...reports: Report[]) =>
    answerServer('GET', '/reports', { status: 200, body: { reports } })

  // React Native's Jest preset mocks `AppState`, so the listeners the app gave it are here.
  const listening = AppState.addEventListener as jest.Mock
  /** Moves the whole app through these states, as the phone reports them. */
  const appGoes = (...states: AppStateStatus[]) =>
    act(async () => {
      for (const state of states) {
        for (const [event, listener] of listening.mock.calls) {
          if (event === 'change') listener(state)
        }
      }
    })
  const leaveTheApp = () => appGoes('inactive', 'background')
  const comeBack = () => appGoes('inactive', 'active')
  const pull = () => {
    const [list] = screen.container
      .queryAll((element) => element.type === 'RCTScrollView')
      .filter((element) => element.props.refreshControl !== undefined)
      .slice(-1)
    return act(async () => list?.props.refreshControl.props.onRefresh())
  }

  async function openReports() {
    listening.mockClear()
    await saveSession('test-session')
    await markUrgentSetupSeen()
    answerServer('GET', NOTICE_PATH, { status: 200, body: { seen: true } })
    answerServer('GET', '/me', { status: 200, body: { ...MEMBER, canModerate: true } })
    answerServer('GET', '/channels', { status: 200, body: CHANNELS })
    await startApp({ initialUrl: '/reports' })
  }

  test('shows a report made while another screen was on top, once it is back in view', async () => {
    answerReports()
    await openReports()
    await screen.findByText('No open reports.')
    await testRouter.push('/settings')
    answerReports(welcome)

    await testRouter.back('/reports')

    expect(await screen.findByText('# Welcome')).toBeOnTheScreen()
  })

  test('shows a report made while the app was away, and asks once', async () => {
    answerReports()
    await openReports()
    await screen.findByText('No open reports.')
    await leaveTheApp()
    const reads = holdServer('GET', '/reports')

    await comeBack()
    await appGoes('inactive', 'active')

    expect(reads.count).toBe(1)
    await reads.answer(0, { status: 200, body: { reports: [welcome] } })
    expect(screen.getByText('# Welcome')).toBeOnTheScreen()
  })

  test('takes a new read on the way back when one was still waiting as the app left, and drops the old answer', async () => {
    const reads = holdServer('GET', '/reports')
    await openReports()
    await screen.findByText('Loading reports')
    await leaveTheApp()

    await comeBack()
    expect(reads.count).toBe(2)
    await reads.answer(1, { status: 200, body: { reports: [welcome] } })
    await reads.answer(0, { status: 200, body: { reports: [] } })

    expect(screen.getByText('# Welcome')).toBeOnTheScreen()
  })

  test('keeps its list through a failed read on the way back, and still says when a pull failed', async () => {
    answerReports(welcome)
    await openReports()
    await screen.findByText('# Welcome')
    await leaveTheApp()
    const reads = holdServer('GET', '/reports')
    await comeBack()
    expect(reads.count).toBe(1)
    await reads.answer(0, failure)
    expect(screen.getByText('# Welcome')).toBeOnTheScreen()
    expect(screen.queryByText(REPORTS_FAILED)).toBeNull()

    answerServer('GET', '/reports', failure)
    await pull()
    expect(screen.getByText(REPORTS_FAILED)).toBeOnTheScreen()

    answerReports(kitchen, welcome)
    await leaveTheApp()
    await comeBack()
    expect(await screen.findByText('# Kitchen')).toBeOnTheScreen()
  })

  // phon#159
  test('hands the screen reader a close that failed each time, and none of its other footers', async () => {
    answerReports()
    await openReports()
    expect(await screen.findByText('No open reports.')).toBeOnTheScreen()
    answerReports(welcome)
    await pull()
    answerServer('POST', '/reports/1/close', failure)

    await fireEvent.press(screen.getByRole('button', { name: /^Close/ }))
    const failed = (await screen.findByText(/could not be closed/)).props.children
    expect(announce.mock.calls).toEqual([[failed]])

    await fireEvent.press(screen.getByRole('button', { name: /^Close/ }))
    expect(await screen.findByText(failed)).toBeOnTheScreen()
    expect(announce.mock.calls).toEqual([[failed], [failed]])

    answerServer('GET', '/reports', failure)
    await pull()
    expect(screen.getByText(REPORTS_FAILED)).toBeOnTheScreen()
    expect(screen.queryByText(failed)).toBeNull()
    expect(announce.mock.calls).toEqual([[failed], [failed]])
  })

  test('takes the reports off the screen of a person who may no longer read them', async () => {
    answerReports(welcome)
    await openReports()
    await screen.findByText('# Welcome')
    await leaveTheApp()
    answerServer('GET', '/reports', { status: 403, body: {} })

    await comeBack()

    expect(await screen.findByText(REFUSED)).toBeOnTheScreen()
    expect(screen.queryByText('# Welcome')).toBeNull()
  })
})
