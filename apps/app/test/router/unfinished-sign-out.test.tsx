import { act } from '@testing-library/react-native'
import * as SecureStore from 'expo-secure-store'
import { AppState } from 'react-native'
import { SESSION_STORAGE_KEY } from '../../src/api/session'
import type * as Push from '../../src/push'
import { answerServer, holdServer, serverRequests, storeSession } from './fakes'
import { startApp } from './start-app'
import { findSignInButton } from './steps'

// A sign-out the server has not answered, across launches. Each `launch` loads the app's modules
// again over the same fake secure store, as a phone that starts the app again does.
// What these tests cannot observe: the phone's real secure store, and the app being stopped.

const SIGN_OUT = 'POST /me/sign-out'
const PUSH_TOKEN = 'ExponentPushToken[phone]'

/** The session and the push token each sign-out request named. */
const sentSignOuts = () =>
  serverRequests
    .filter(({ route }) => route === SIGN_OUT)
    .map(({ headers, body }) => [
      headers.get('Authorization'),
      (body as { deviceToken?: string } | undefined)?.deviceToken,
    ])

/**
 * Starts the app's session and sign-out modules afresh, as a new launch does. The modules take the
 * secure store's functions as they load, so `failing` names the ones that fail in this launch alone,
 * `failingRead` the key whose first read does, and `cutOffDelete` starts deletes that never end.
 */
async function launch({
  failing = [],
  failingRead,
  cutOffDelete = false,
}: {
  failing?: ('setItemAsync' | 'deleteItemAsync')[]
  failingRead?: string
  cutOffDelete?: boolean
} = {}) {
  let app!: typeof import('../../src/sign-out') &
    typeof import('../../src/api/session') &
    Pick<typeof import('../../src/api/client'), 'getChannels'>
  jest.isolateModules(() => {
    const secureStore = require('expo-secure-store')
    const working = { ...secureStore }
    for (const call of failing) {
      secureStore[call] = async () => {
        throw new Error('keychain locked')
      }
    }
    if (cutOffDelete) secureStore.deleteItemAsync = () => new Promise(() => {})
    let reads = 0
    secureStore.getItemAsync = async (key: string) => {
      if (key === failingRead && reads++ === 0) throw new Error('keychain locked')
      return working.getItemAsync(key)
    }
    const { getChannels } = require('../../src/api/client')
    app = { ...require('../../src/sign-out'), ...require('../../src/api/session'), getChannels }
    Object.assign(secureStore, working)
  })
  await app.loadSession()
  return app
}

/** The sign-out on an earlier launch that the server never answered. */
async function signOutOffline() {
  const earlier = await launch()
  await earlier.saveSession('church-1.left')
  await earlier.signOutOnThisPhone()
  serverRequests.length = 0
}

beforeEach(() => {
  jest
    .spyOn(jest.requireMock<typeof Push>('../../src/push'), 'registeredPushToken')
    .mockResolvedValue(PUSH_TOKEN)
})
afterEach(() => {
  jest.restoreAllMocks()
})

test('the app finishes it at the next start, and again as it comes to the front', async () => {
  await signOutOffline()
  const listening = jest.mocked(AppState.addEventListener)
  listening.mockClear()

  await startApp()
  await findSignInButton()
  expect(sentSignOuts()).toEqual([['Bearer church-1.left', PUSH_TOKEN]])

  answerServer('POST', '/me/sign-out', { status: 204 })
  const toFront = async () => {
    await act(async () => {
      for (const [event, listener] of listening.mock.calls) {
        if (event === 'change') listener('active')
      }
    })
  }
  await toFront()
  expect(sentSignOuts()).toHaveLength(2)

  // The server has ended it, so nothing is left to finish.
  await toFront()
  expect(sentSignOuts()).toHaveLength(2)
})

test.each([
  [204, 'ended it'],
  [401, 'no longer has it'],
])('a %i, the server %s, finishes it for good', async (status) => {
  await signOutOffline()
  answerServer('POST', '/me/sign-out', { status })

  await (await launch()).finishSignOuts()
  await (await launch()).finishSignOuts()

  expect(sentSignOuts()).toHaveLength(1)
})

test('any other answer leaves it for the next try', async () => {
  await signOutOffline()
  answerServer('POST', '/me/sign-out', { status: 503 })

  await (await launch()).finishSignOuts()
  await (await launch()).finishSignOuts()

  expect(sentSignOuts()).toHaveLength(2)
})

test('a sign-out the server answered leaves nothing to finish', async () => {
  answerServer('POST', '/me/sign-out', { status: 204 })
  await signOutOffline()

  await (await launch()).finishSignOuts()

  expect(sentSignOuts()).toEqual([])
})

test('a later launch names the phone too, while nobody is signed in', async () => {
  await signOutOffline()

  await (await launch()).finishSignOuts()

  expect(sentSignOuts()).toEqual([['Bearer church-1.left', PUSH_TOKEN]])
})

test('someone signed in meanwhile stays signed in, and this phone keeps alerting them', async () => {
  await signOutOffline()
  const app = await launch()
  await app.saveSession('church-1.newer')
  answerServer('POST', '/me/sign-out', { status: 204 })

  await app.finishSignOuts()

  expect(sentSignOuts()).toEqual([['Bearer church-1.left', undefined]])
  expect(app.bearerToken()).toBe('church-1.newer')
  expect((await launch()).bearerToken()).toBe('church-1.newer')
})

test('someone from another church signed in meanwhile gets no more alerts of the last person', async () => {
  await signOutOffline()
  const app = await launch()
  await app.saveSession('church-2.newer')
  answerServer('POST', '/me/sign-out', { status: 204 })

  await app.finishSignOuts()

  expect(sentSignOuts()).toEqual([['Bearer church-1.left', PUSH_TOKEN]])
})

test('someone who signs in while the phone looks up its push token keeps their alerts', async () => {
  await signOutOffline()
  answerServer('POST', '/me/sign-out', { status: 204 })
  const app = await launch()
  jest
    .mocked(jest.requireMock<typeof Push>('../../src/push').registeredPushToken)
    .mockImplementation(async () => {
      await app.saveSession('church-1.newer')
      return PUSH_TOKEN
    })

  await app.finishSignOuts()

  expect(sentSignOuts()).toEqual([['Bearer church-1.left', undefined]])
})

test('a start that cannot read the newer session leaves it for the next one', async () => {
  await signOutOffline()
  await (await launch()).saveSession('church-1.newer')
  const app = await launch({ failingRead: SESSION_STORAGE_KEY })
  expect(app.bearerToken()).toBeNull()

  await app.finishSignOuts()

  expect((await launch()).bearerToken()).toBe('church-1.newer')
})

test('a sign-out still under way is not sent a second time', async () => {
  const request = holdServer('POST', '/me/sign-out')
  const app = await launch()
  await app.saveSession('leaving-session')
  const leaving = app.signOutOnThisPhone()
  await act(async () => {})

  await app.finishSignOuts()

  expect(request.count).toBe(1)
  await request.answer(0, { status: 204 })
  await leaving
})

test('an app stopped in the middle of a sign-out starts signed out', async () => {
  holdServer('POST', '/me/sign-out')
  const app = await launch()
  await app.saveSession('leaving-session')
  void app.signOutOnThisPhone()
  await act(async () => {})

  expect((await launch()).bearerToken()).toBeNull()
  // Nor when that start cannot read what is left to finish.
  const unread = await launch({ failingRead: 'phon.unfinished-sign-outs' })
  expect(unread.bearerToken()).toBeNull()
})

test('a session refused while its sign-out runs does not come back when the phone never deleted it', async () => {
  const request = holdServer('POST', '/me/sign-out')
  answerServer('GET', '/channels', { status: 401 })
  const app = await launch({ cutOffDelete: true })
  await app.saveSession('church-1.left')
  void app.signOutOnThisPhone()
  await act(async () => {})
  await expect(app.getChannels()).rejects.toThrow()
  await request.answer(0, { status: 204 })

  expect((await launch()).bearerToken()).toBeNull()
})

test('a session the phone failed to delete does not come back, and is deleted later', async () => {
  answerServer('POST', '/me/sign-out', { status: 204 })
  const app = await launch({ failing: ['deleteItemAsync'] })
  await app.saveSession('stuck-session')
  await app.signOutOnThisPhone()
  expect(app.bearerToken()).toBeNull()

  const next = await launch({ failing: ['deleteItemAsync'] })
  expect(next.bearerToken()).toBeNull()
  await next.finishSignOuts()

  const last = await launch()
  expect(last.bearerToken()).toBeNull()
  expect(await SecureStore.getItemAsync(SESSION_STORAGE_KEY)).toBe('stuck-session')
  await last.finishSignOuts()
  expect(await SecureStore.getItemAsync(SESSION_STORAGE_KEY)).toBeNull()
})

test('a sign-out on a phone that keeps nothing still signs out', async () => {
  storeSession('test-session')
  answerServer('POST', '/me/sign-out', { status: 204 })
  const app = await launch({ failing: ['setItemAsync', 'deleteItemAsync'] })
  expect(app.bearerToken()).toBe('test-session')

  await app.signOutOnThisPhone()

  expect(app.bearerToken()).toBeNull()
  expect(sentSignOuts()).toHaveLength(1)
})
