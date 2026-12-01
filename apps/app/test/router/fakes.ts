import Constants, { ExecutionEnvironment } from 'expo-constants'
import type * as WebBrowser from 'expo-web-browser'

/**
 * The fakes every router test runs on, registered once for every test file by Jest's
 * `setupFiles`. Each one replaces a boundary the real layout and screens call, never a screen or
 * the layout, so the app's own session, appearance, urgent setup, oversight notice and sign-in
 * code runs as it does on a phone:
 *
 * - the device's secure store, which holds the stored session, the appearance choice and the
 *   urgent setup answer: an in-memory store that starts empty, so the app starts signed out;
 * - the app's push module, whose import already reaches the native notifications module;
 * - the server: `fetch`, answering only the routes a test gave it;
 * - Planning Center's auth session: `WebBrowser.openAuthSessionAsync`, answering as a test said.
 *
 * Jest gives each test file a fresh module registry, so each file starts with an empty store and
 * the app's module state unread. Within a file the app's module state carries from one test to
 * the next, as it does across screens on a phone, so a test that needs a fresh launch goes in its
 * own file.
 */

const mockSecureStore = new Map<string, string>()

jest.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => mockSecureStore.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => {
    mockSecureStore.set(key, value)
  },
  deleteItemAsync: async (key: string) => {
    mockSecureStore.delete(key)
  },
}))

/** Stores a session token on the fake device, as a sign-in on an earlier launch left it. */
export function storeSession(token: string): void {
  // The key `src/api/session.ts` keeps the session under.
  mockSecureStore.set('phon.session', token)
}

jest.mock('../../src/push', () => ({
  keepRegisteredForPush: () => () => {},
  registerForPush: async () => {},
  registeredPushToken: async () => null,
  subscribePushReceived: () => () => {},
  setAppBadgeCount: async () => false,
}))

/** The origin the fake server answers on: a reserved name (RFC 2606), as in the node tests. */
const SERVER_ORIGIN = 'https://phon.example'
process.env.EXPO_PUBLIC_PHON_API_URL = SERVER_ORIGIN

interface ServerAnswer {
  status: number
  body?: unknown
}

const serverAnswers = new Map<string, ServerAnswer>()

/**
 * Has the fake server answer `METHOD /path` with a status and a JSON body. A route no test
 * answered fails as an unreachable server does, so a call the test did not expect shows as the
 * app's own failure state rather than as a made-up answer.
 */
export function answerServer(method: string, path: string, answer: ServerAnswer): void {
  serverAnswers.set(`${method} ${path}`, answer)
}

globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  const answer =
    url.origin === SERVER_ORIGIN
      ? serverAnswers.get(`${init?.method ?? 'GET'} ${url.pathname}`)
      : undefined
  if (answer === undefined) throw new TypeError(`Network request failed: ${url.href}`)
  return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), {
    status: answer.status,
    headers: { 'Content-Type': 'application/json' },
  })
})

// Phon runs as a development or release build, both `Bare`. jest-expo leaves the environment
// unset, which expo-linking reads as Expo Go: `Linking.parse` then reads Expo Go's linking URI,
// which is unset too, and throws on the auth session's return URL.
Constants.executionEnvironment = ExecutionEnvironment.Bare

/** How the next Planning Center auth session ends, from the person's side. */
export type PlanningCenterAnswer = 'approve' | 'cancel'

let mockPlanningCenterAnswer: PlanningCenterAnswer = 'cancel'

/**
 * Sets how the next Planning Center auth sessions end. `approve` returns to the app's return URL
 * with a code and the state the app sent, as Planning Center does after the person allows access;
 * `cancel` is the person closing the sheet. Until a test says otherwise, the person cancels.
 */
export function planningCenterAnswers(answer: PlanningCenterAnswer): void {
  mockPlanningCenterAnswer = answer
}

jest.mock('expo-web-browser', () => {
  const actual = jest.requireActual<typeof WebBrowser>('expo-web-browser')
  return {
    ...actual,
    openAuthSessionAsync: async (
      url: string,
      returnUrl: string,
    ): Promise<WebBrowser.WebBrowserAuthSessionResult> => {
      if (mockPlanningCenterAnswer === 'cancel') {
        return { type: actual.WebBrowserResultType.CANCEL }
      }
      const state = new URL(url).searchParams.get('state') ?? ''
      return { type: 'success', url: `${returnUrl}?code=test-code&state=${state}` }
    },
  }
})
