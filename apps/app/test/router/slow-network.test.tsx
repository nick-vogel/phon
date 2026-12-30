import { ReadableStream, type ReadableStreamDefaultController } from 'node:stream/web'
import { TextEncoder } from 'node:util'
import type { Member, Report } from '@phon/api-types'
import { fireEvent, renderHook, screen, testRouter } from 'expo-router/testing-library'
import { act } from 'react'
import {
  AccessibilityInfo,
  Alert,
  type AlertButton,
  AppState,
  type AppStateStatus,
} from 'react-native'
import { channelsChanged, forgetMe, getMe } from '../../src/api/client'
import { bearerToken, clearSession, saveSession } from '../../src/api/session'
import type * as Push from '../../src/push'
import { signOutOnThisPhone, useSigningOut } from '../../src/sign-out'
import { markUrgentSetupSeen } from '../../src/urgent-setup'
import { installChannelSocket } from './channel-socket'
import {
  alertAnswers,
  answerServer,
  holdServer,
  planningCenterAnswers,
  receivePush,
  serverRequests,
} from './fakes'
import { answerSignedIn, CHANNELS, MEMBER, signIn } from './signed-in'
import { startApp } from './start-app'
import { findSignInButton } from './steps'

// The launch, the channel list, the Reports screen, a birthdate conflict, sign out and the member's
// read on a network that never answers, or that fails for a while (phon#98, phon#100, phon#118,
// phon#160), and what the screen reader is handed there (phon#159). What these tests cannot observe,
// and the Simulator walk that covers them: see `startApp`. Jest draws no native launch screen, so a
// frame with nothing in it stands for it, and its preset mocks `AccessibilityInfo`, so VoiceOver and
// TalkBack are for that walk too.

const NOTICE_PATH = '/me/oversight-notice'
const LIST_FAILED = 'Channels could not be loaded. Pull down to try again.'
const failure = { status: 500, body: { error: 'transient' } }

const announce = AccessibilityInfo.announceForAccessibility as jest.Mock

// React Native's Jest preset mocks `AppState`, so the listeners the app gave it are here.
const listening = AppState.addEventListener as jest.Mock

beforeEach(() => {
  announce.mockClear()
  listening.mockClear()
})

/** Moves the whole app through these states, as the phone reports them. */
const appGoes = (...states: AppStateStatus[]) =>
  act(async () => {
    for (const state of states) {
      for (const [event, listener] of listening.mock.calls) {
        if (event === 'change') listener(state)
      }
    }
  })

const refresh = () => {
  const [list] = screen.container
    .queryAll((element) => element.type === 'RCTScrollView')
    .filter((element) => element.props.refreshControl !== undefined)
    .slice(-1)
  return list?.props.refreshControl.props.onRefresh()
}
/** Pulls the list on top down to refresh it, and waits until the refresh ends. */
const pull = () => act(async () => refresh())
/** The same pull, not waited for, since the test holds its answer. */
const startPull = () =>
  act(async () => {
    refresh()
  })

/** Passes the time limit of a request the app waits for. */
async function waitOutTheLimit() {
  await act(async () => {
    jest.advanceTimersByTime(10_000)
  })
}

test('phon#98: a launch whose notice request never answers gives way to a screen the member can act on', async () => {
  await signIn()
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
  await signIn()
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
  answerSignedIn()
  const notice = holdServer('GET', NOTICE_PATH)
  planningCenterAnswers('approve')
  await startApp({ initialUrl: '/sign-in' })

  await fireEvent.press(await findSignInButton())

  expect(await screen.findByText('Loading channels')).toBeOnTheScreen()
  await notice.answer(0, { status: 200, body: { seen: true } })
  expect(await screen.findByRole('button', { name: /^Welcome/ })).toBeOnTheScreen()
})

describe('phon#214: the list asked for while the notice is checked', () => {
  const FRESH = {
    status: 200,
    body: { channels: [{ id: 'channel-2', name: 'Fresh', kind: 'open', canPost: true }] },
  }
  const asked = (path: string) =>
    serverRequests.filter(({ route }) => route === `GET ${path}`).length

  /** Starts the app with the notice held, and answers it once the list has been asked for. */
  async function startBehindNotice(initialUrl = '/') {
    const notice = holdServer('GET', NOTICE_PATH)
    await startApp({ initialUrl })
    expect(notice.count).toBe(1)
    expect([asked('/me'), asked('/channels')]).toEqual([1, 1])
    return notice
  }

  test('shows nothing until the notice is settled, is used once, and the next focus asks again', async () => {
    installChannelSocket()
    await signIn()
    const notice = await startBehindNotice()
    // The launch screen still covers the app, so the layout draws no text at all.
    expect(screen.queryByText(/./)).toBeNull()

    await notice.answer(0, { status: 200, body: { seen: true } })
    expect(await screen.findByRole('button', { name: /^Welcome/ })).toBeOnTheScreen()
    expect([asked('/me'), asked('/channels')]).toEqual([1, 1])

    await fireEvent.press(screen.getByRole('button', { name: /^Welcome/ }))
    await screen.findByRole('button', { name: 'Send' })
    answerServer('GET', '/channels', FRESH)
    await testRouter.back('/')
    expect(await screen.findByRole('button', { name: /^Fresh/ })).toBeOnTheScreen()
    expect(asked('/channels')).toBe(2)
  })

  test.each([
    ['unseen', { status: 200, body: { seen: false } }],
    ['failed', failure],
  ])('is dropped with the member when the notice is %s', async (_how, answer) => {
    await signIn()
    answerServer('PUT', NOTICE_PATH, { status: 204 })
    const notice = await startBehindNotice()
    answerServer('GET', '/channels', FRESH)
    answerServer('GET', '/me', { status: 200, body: { ...MEMBER, canCreate: ['open'] } })

    await notice.answer(0, answer)
    await fireEvent.press(await screen.findByRole('button', { name: 'I understand' }))

    expect(await screen.findByRole('button', { name: /^Fresh/ })).toBeOnTheScreen()
    expect(await screen.findByRole('button', { name: 'New channel' })).toBeOnTheScreen()
  })

  test('is dropped at a sign-out, and a sign-in asks for no list before its notice', async () => {
    await signIn()
    await startBehindNotice()
    await act(async () => clearSession())
    await findSignInButton()
    const notice = holdServer('GET', NOTICE_PATH)
    answerServer('GET', '/channels', FRESH)

    await act(async () => saveSession('next-session'))
    expect(notice.count).toBe(1)
    expect(asked('/channels')).toBe(1)
    await notice.answer(0, { status: 200, body: { seen: true } })

    expect(await screen.findByRole('button', { name: /^Fresh/ })).toBeOnTheScreen()
  })

  test.each([
    ['it is 10 seconds old', waitOutTheLimit],
    ['a push arrived', receivePush],
    ['the app learned of a change to the channels', async () => channelsChanged()],
  ])('is dropped when the app opened on another screen and %s', async (_when, happens) => {
    await signIn()
    const notice = await startBehindNotice('/settings')
    await notice.answer(0, { status: 200, body: { seen: true } })
    await screen.findByRole('button', { name: 'Sign out' })
    answerServer('GET', '/channels', FRESH)

    await happens()
    await testRouter.navigate('/')

    expect(await screen.findByRole('button', { name: /^Fresh/ })).toBeOnTheScreen()
  })

  test('says it could not be loaded when it failed, and a pull asks again', async () => {
    await signIn()
    answerServer('GET', '/channels', failure)
    const notice = await startBehindNotice()
    await notice.answer(0, { status: 200, body: { seen: true } })

    expect(await screen.findByText(LIST_FAILED)).toBeOnTheScreen()
    expect(asked('/channels')).toBe(1)
    answerServer('GET', '/channels', FRESH)
    await pull()
    expect(screen.getByRole('button', { name: /^Fresh/ })).toBeOnTheScreen()
  })

  test('signs the member out when the server no longer takes the session, before the notice answers', async () => {
    await signIn()
    answerServer('GET', '/me', { status: 401 })
    answerServer('GET', '/channels', { status: 401 })
    await startBehindNotice()

    expect(await findSignInButton()).toBeOnTheScreen()
  })
})

test('phon#100: a list that loaded stays through a reload that fails under a channel', async () => {
  installChannelSocket()
  await signIn()
  await startApp({ initialUrl: '/' })
  await fireEvent.press(await screen.findByRole('button', { name: /^Welcome/ }))
  await screen.findByRole('button', { name: 'Send' })

  answerServer('GET', '/channels', failure)
  await appGoes('active')
  holdServer('GET', '/channels')
  await testRouter.back('/')

  expect(await screen.findByRole('button', { name: /^Welcome/ })).toBeOnTheScreen()
  expect(screen.queryByText(LIST_FAILED)).toBeNull()
})

test('phon#100: a pull that fails says so above the list, until a load lands', async () => {
  await signIn()
  await startApp({ initialUrl: '/' })
  await screen.findByRole('button', { name: /^Welcome/ })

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
  await signIn()
  await startApp({ initialUrl: '/' })
  await screen.findByRole('button', { name: /^Welcome/ })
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
  await signIn()
  await startApp({ initialUrl: '/' })
  await screen.findByRole('button', { name: /^Welcome/ })
  const lists = holdServer('GET', '/channels')
  await startPull()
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
  await signIn()
  await startApp({ initialUrl: '/' })
  await screen.findByRole('button', { name: /^Welcome/ })
  const lists = holdServer('GET', '/channels')

  await startPull()
  await appGoes('active')
  expect(lists.count).toBe(2)
  await lists.answer(0, failure)
  await lists.answer(1, failure)

  expect(await screen.findByText(LIST_FAILED)).toBeOnTheScreen()
  expect(screen.getByRole('button', { name: /^Welcome/ })).toBeOnTheScreen()
})

test('phon#100: a list that never loaded still shows its error', async () => {
  await signIn()
  answerServer('GET', '/channels', failure)
  await startApp({ initialUrl: '/' })

  expect(await screen.findByText(LIST_FAILED)).toBeOnTheScreen()
})

// phon#159. The line is under the form while the reload waits, and under the date on file after it.
test('the screen reader is handed a birthdate conflict once, though its line moves when a slow reload lands', async () => {
  await signIn()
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

  const leaveTheApp = () => appGoes('inactive', 'background')
  const comeBack = () => appGoes('inactive', 'active')
  async function openReports() {
    await signIn({ me: { ...MEMBER, canModerate: true } })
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

describe('phon#160: sign out', () => {
  const SIGN_OUT_PATH = '/me/sign-out'
  const alert = Alert.alert as unknown as jest.Mock
  let phoneToken: jest.SpyInstance

  beforeEach(() => {
    alert.mockClear()
    // `fakes.ts` mocks the module, and the app calls through the mock's own object.
    phoneToken = jest.spyOn(jest.requireMock<typeof Push>('../../src/push'), 'registeredPushToken')
  })
  afterEach(() => {
    phoneToken.mockRestore()
  })

  const row = () => screen.findByRole('button', { name: 'Sign out' })

  async function openSettings() {
    await signIn()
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
    serverRequests.filter(({ route }) => route === `POST ${SIGN_OUT_PATH}`).map(({ body }) => body)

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
    expect(sentBodies()).toEqual([{ deviceToken: 'ExponentPushToken[phone]' }])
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

  // phon#10: the root layout takes Settings down when the session changes, so only the hook shows it.
  test('stops showing as running once a newer session takes the place of the one signing out', async () => {
    const request = holdServer('POST', SIGN_OUT_PATH)
    await saveSession('test-session')
    const { result } = await renderHook(useSigningOut)
    await act(async () => void signOutOnThisPhone())
    const before = result.current
    await act(async () => saveSession('newer-session'))
    const after = result.current
    // Ends the sign-out before a failure can leave it running into the next test.
    await request.answer(0, { status: 204 })

    expect({ before, after }).toEqual({ before: true, after: false })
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
    await signIn()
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

describe('phon#160: a read of the member whose answer comes in pieces', () => {
  const NAMED: Member = { ...MEMBER, name: 'Zoë Example' }
  const bytes = new TextEncoder().encode(JSON.stringify(NAMED))
  // Inside the two bytes of the "ë", so neither piece is text on its own.
  const split = bytes.indexOf(0xc3) + 1

  /** Has the next request answered at once, with a body that the test sends piece by piece. */
  function answerInPieces() {
    let body: ReadableStreamDefaultController<Uint8Array> | undefined
    const dropped = jest.fn()
    const stream = new ReadableStream<Uint8Array>({
      start: (controller) => {
        body = controller
      },
      cancel: dropped,
    })
    const fetched = globalThis.fetch as jest.Mock
    // React Native's types know no stream as a body.
    fetched.mockResolvedValueOnce(new Response(stream as unknown as string))
    return {
      dropped,
      send: (piece: Uint8Array) => act(async () => body?.enqueue(piece)),
      end: () => act(async () => body?.close()),
    }
  }

  const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms))

  beforeEach(async () => {
    jest.useFakeTimers()
    await saveSession('test-session')
  })

  test('is not cut off while pieces still arrive, however long the whole answer takes', async () => {
    const answer = answerInPieces()
    const waiting = [getMe(), getMe()]
    const settled = jest.fn()
    Promise.all(waiting).then(settled, settled)

    await wait(9_000)
    await answer.send(bytes.slice(0, split))
    await wait(9_000)
    await answer.send(bytes.slice(split))
    await wait(9_000)
    expect(settled).not.toHaveBeenCalled()
    await answer.end()

    expect(await Promise.all(waiting)).toEqual([NAMED, NAMED])
    expect(globalThis.fetch).toHaveBeenCalledTimes(1)
    // No timer is left to abort a read that has ended.
    const { signal } = jest.mocked(globalThis.fetch).mock.calls[0]?.[1] ?? {}
    await wait(10_000)
    expect(signal?.aborted).toBe(false)
  })

  test('fails ten seconds after its last piece, lets the answer go, and the next read asks again', async () => {
    const answer = answerInPieces()
    const failed = jest.fn()
    getMe().catch(failed)
    await wait(9_000)
    await answer.send(bytes.slice(0, split))
    await wait(5_000)
    // An empty piece is no progress.
    await answer.send(new Uint8Array())
    await wait(4_999)
    expect(failed).not.toHaveBeenCalled()
    await wait(1)

    expect(failed).toHaveBeenCalledTimes(1)
    expect(answer.dropped).toHaveBeenCalledTimes(1)
    answerServer('GET', '/me', { status: 200, body: MEMBER })
    expect(await getMe()).toEqual(MEMBER)
  })

  test('does not replace a newer read when it ends after the member was forgotten', async () => {
    const answer = answerInPieces()
    const older = getMe()
    await answer.send(bytes.slice(0, split))
    forgetMe()
    answerServer('GET', '/me', { status: 200, body: MEMBER })
    expect(await getMe()).toEqual(MEMBER)

    await answer.send(bytes.slice(split))
    await answer.end()

    expect(await older).toEqual(NAMED)
    expect(await getMe()).toEqual(MEMBER)
    expect(globalThis.fetch).toHaveBeenCalledTimes(2)
  })
})
