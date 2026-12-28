import type { ChannelList, Member, Report } from '@phon/api-types'
import { fireEvent, screen, testRouter } from 'expo-router/testing-library'
import { act } from 'react'
import {
  AccessibilityInfo,
  Alert,
  type AlertButton,
  AppState,
  type AppStateStatus,
} from 'react-native'
import { channelsChanged, getMe } from '../../src/api/client'
import { bearerToken, saveSession } from '../../src/api/session'
import type * as Push from '../../src/push'
import { markUrgentSetupSeen } from '../../src/urgent-setup'
import { installChannelSocket } from './channel-socket'
import {
  alertAnswers,
  answerServer,
  holdServer,
  planningCenterAnswers,
  serverRequests,
} from './fakes'
import { startApp } from './start-app'
import { findSignInButton } from './steps'

// The launch, the channel list, the Reports screen, sign out and the member's read on a network that
// never answers, or that fails for a while (phon#98, phon#100, phon#118, phon#160). What these tests cannot observe, and the Simulator walk that covers them:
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

/** Passes the time limit of a request the app waits for. */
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

describe('phon#160: sign out', () => {
  const SIGN_OUT_PATH = '/me/sign-out'
  const announce = AccessibilityInfo.announceForAccessibility as jest.Mock
  const alert = Alert.alert as unknown as jest.Mock
  let phoneToken: jest.SpyInstance

  beforeEach(() => {
    announce.mockClear()
    alert.mockClear()
    // `fakes.ts` mocks the module, and the app calls through the mock's own object.
    phoneToken = jest.spyOn(jest.requireMock<typeof Push>('../../src/push'), 'registeredPushToken')
  })
  afterEach(() => {
    phoneToken.mockRestore()
  })

  const row = () => screen.findByRole('button', { name: 'Sign out' })

  async function openSettings() {
    await saveSession('test-session')
    await markUrgentSetupSeen()
    answerServer('GET', NOTICE_PATH, { status: 200, body: { seen: true } })
    answerServer('GET', '/me', { status: 200, body: MEMBER })
    answerServer('GET', '/channels', { status: 200, body: CHANNELS })
    await startApp({ initialUrl: '/' })
    await fireEvent.press(await screen.findByRole('button', { name: 'Settings' }))
    await row()
  }

  async function confirmSignOut() {
    alertAnswers('Sign out')
    await fireEvent.press(await row())
  }

  /** The body of each sign-out request the app sent. */
  const sentBodies = () =>
    (globalThis.fetch as jest.Mock).mock.calls
      .filter(([url]) => String(url).endsWith(SIGN_OUT_PATH))
      .map(([, init]) => init.body)

  test('reaches the signed-out screen within the limit when the server never answers', async () => {
    const request = holdServer('POST', SIGN_OUT_PATH)
    await openSettings()

    await confirmSignOut()
    expect(request.count).toBe(1)
    await waitOutTheLimit()

    expect(await findSignInButton()).toBeOnTheScreen()
  })

  test('shows that it is running from the confirm on, takes no second tap, and ends when the server answers', async () => {
    phoneToken.mockResolvedValue('ExponentPushToken[phone]')
    const request = holdServer('POST', SIGN_OUT_PATH)
    await openSettings()
    // The person taps Cancel, or dismisses the alert.
    await fireEvent.press(await row())
    expect(await row()).toBeEnabled()

    await confirmSignOut()
    expect(await row()).toBeBusy()
    expect(await row()).toBeDisabled()
    expect(announce).toHaveBeenCalledTimes(1)
    await confirmSignOut()

    expect(request.count).toBe(1)
    expect(sentBodies()).toEqual([JSON.stringify({ deviceToken: 'ExponentPushToken[phone]' })])
    await request.answer(0, { status: 204 })
    expect(await findSignInButton()).toBeOnTheScreen()
  })

  test('starts once when two alerts are both confirmed', async () => {
    const request = holdServer('POST', SIGN_OUT_PATH)
    await openSettings()
    await fireEvent.press(await row())
    await fireEvent.press(await row())
    const confirms = alert.mock.calls.map(([, , buttons]: [string, string, AlertButton[]]) =>
      buttons.find((button) => button.text === 'Sign out'),
    )
    expect(confirms).toHaveLength(2)

    await act(async () => {
      for (const confirm of confirms) confirm?.onPress?.()
    })

    expect(request.count).toBe(1)
    await request.answer(0, { status: 204 })
    expect(await findSignInButton()).toBeOnTheScreen()
  })

  test('still shows as running, and takes no tap, on Settings opened again meanwhile', async () => {
    const request = holdServer('POST', SIGN_OUT_PATH)
    await openSettings()
    await confirmSignOut()

    await testRouter.back('/')
    await fireEvent.press(await screen.findByRole('button', { name: 'Settings' }))

    expect(await row()).toBeBusy()
    await confirmSignOut()
    expect(request.count).toBe(1)
    await request.answer(0, { status: 204 })
    expect(await findSignInButton()).toBeOnTheScreen()
  })

  test("asks the server and ends within the limit when the phone's push token never comes", async () => {
    phoneToken.mockReturnValue(new Promise(() => {}))
    const request = holdServer('POST', SIGN_OUT_PATH)
    await openSettings()

    await confirmSignOut()
    await act(async () => {
      jest.advanceTimersByTime(2000)
    })
    expect(request.count).toBe(1)
    await act(async () => {
      jest.advanceTimersByTime(8000)
    })

    expect(await findSignInButton()).toBeOnTheScreen()
  })

  test("signs out when the phone's push token cannot be read", async () => {
    phoneToken.mockRejectedValue(new Error('keychain locked'))
    answerServer('POST', SIGN_OUT_PATH, { status: 204 })
    await openSettings()

    await confirmSignOut()

    expect(await findSignInButton()).toBeOnTheScreen()
    expect(sentBodies()).toStrictEqual([undefined])
  })

  test('leaves a sign-in made while it waited, and that session can sign out', async () => {
    let tokenComes = (_token: string | null) => {}
    phoneToken.mockReturnValueOnce(
      new Promise<string | null>((resolve) => {
        tokenComes = resolve
      }),
    )
    const request = holdServer('POST', SIGN_OUT_PATH)
    await openSettings()
    await confirmSignOut()
    // The server ends the session meanwhile, and the person signs in again.
    answerServer('GET', '/channels', { status: 401 })
    await act(async () => channelsChanged())
    await findSignInButton()
    answerServer('GET', '/channels', { status: 200, body: CHANNELS })
    await act(async () => saveSession('newer-session'))
    await fireEvent.press(await screen.findByRole('button', { name: 'Settings' }))

    await act(async () => tokenComes(null))
    expect(await row()).toBeEnabled()
    await request.answer(0, { status: 204 })

    expect(bearerToken()).toBe('newer-session')
    await confirmSignOut()
    expect(request.count).toBe(2)
    await request.answer(1, { status: 204 })
    expect(await findSignInButton()).toBeOnTheScreen()
    const sessions = serverRequests
      .filter(({ route }) => route === `POST ${SIGN_OUT_PATH}`)
      .map(({ headers }) => headers.get('authorization'))
    expect(sessions).toEqual(['Bearer test-session', 'Bearer newer-session'])
  })
})

describe('phon#160: a read of the member that never answers', () => {
  const ADMIN: Member = { ...MEMBER, role: 'admin', canCreate: ['open'], canModerate: true }

  test('serves the list and Settings with one request, fails within the limit, and the next read asks again', async () => {
    await saveSession('test-session')
    await markUrgentSetupSeen()
    answerServer('GET', NOTICE_PATH, { status: 200, body: { seen: true } })
    answerServer('GET', '/channels', { status: 200, body: CHANNELS })
    const reads = holdServer('GET', '/me')
    await startApp({ initialUrl: '/' })
    await fireEvent.press(await screen.findByRole('button', { name: 'Settings' }))
    await screen.findByRole('button', { name: 'Sign out' })
    expect(reads.count).toBe(1)

    await waitOutTheLimit()
    await testRouter.back('/')
    expect(reads.count).toBe(2)
    await reads.answer(1, { status: 200, body: ADMIN })

    expect(await screen.findByRole('button', { name: 'New channel' })).toBeOnTheScreen()
    await fireEvent.press(screen.getByRole('button', { name: 'Settings' }))
    expect(await screen.findByRole('button', { name: 'Reports' })).toBeOnTheScreen()
    expect(reads.count).toBe(2)
  })

  test('changes nothing when its answer comes after a newer one', async () => {
    jest.useFakeTimers()
    await saveSession('test-session')
    // A platform that does not heed the abort: the old answer still arrives.
    let answerLate = (_response: Response) => {}
    const fetched = globalThis.fetch as jest.Mock
    fetched.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          answerLate = resolve
        }),
    )
    const failed = jest.fn()
    getMe().catch(failed)
    await waitOutTheLimit()
    expect(failed).toHaveBeenCalledTimes(1)

    answerServer('GET', '/me', { status: 200, body: ADMIN })
    expect(await getMe()).toEqual(ADMIN)
    await act(async () => answerLate(new Response(JSON.stringify(MEMBER), { status: 200 })))

    expect(await getMe()).toEqual(ADMIN)
    expect(fetched).toHaveBeenCalledTimes(2)
  })
})
