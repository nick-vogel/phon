import Constants, { ExecutionEnvironment } from 'expo-constants'
import type * as ExpoLinking from 'expo-linking'
import type * as WebBrowser from 'expo-web-browser'
import { act } from 'react'
import { Alert, type AlertButton } from 'react-native'
import { SESSION_STORAGE_KEY } from '../../src/api/session'
import { OPENED_PUSH_STORAGE_KEY } from '../../src/opened-push'
import { store } from '../../src/store'

/**
 * The fakes every router test runs on, registered once for every test file by Jest's
 * `setupFiles`. Each one replaces a boundary the real layout and screens call, never a screen or
 * the layout, so the app's own session, appearance, urgent setup, oversight notice and sign-in
 * code runs as it does on a phone:
 *
 * - the device's secure store, which holds the stored session, the appearance choice and the
 *   urgent setup answer: an in-memory store that starts empty, so the app starts signed out;
 * - the app's push module, whose import already reaches the native notifications module;
 * - the native application version, which expo-application reads from the build: `1.4.2`;
 * - the server: the global `fetch`, answering only the routes a test gave it, and recording what
 *   every request asked for. Three paths to the server do not go through it: photo uploads,
 *   which use `expo/fetch`, image downloads, which use expo-file-system, and the channel's
 *   WebSocket. A test that reaches one fakes it first;
 * - Planning Center's auth session: `WebBrowser.openAuthSessionAsync`, answering as a test said;
 * - links that reach the running app: expo-linking's `url` event, which `openLink` sends;
 * - the native alert: `Alert.alert`, which taps the button a test named.
 *
 * Jest gives each test file a fresh module registry, so each file starts with an empty store and
 * the app's module state unread. `reset.ts` clears the fakes, session (`clearSession`, which
 * leaves `session.loaded` true) and sync-connected notice after every test so related flows share
 * a file. A test that needs a fresh unread launch (`loadSession()` from SecureStore) or sets a
 * one-way module latch (`update-required.ts`) goes in its own file or uses `jest.isolateModules`.
 */

const mockSecureStore = new Map<string, string>()

const mockSecureStoreReads: string[] = []

/** The key of every read of the fake device's secure store since the last reset, in order. */
export const secureStoreReads: readonly string[] = mockSecureStoreReads

jest.mock('expo-secure-store', () => ({
  getItemAsync: async (key: string) => {
    mockSecureStoreReads.push(key)
    return mockSecureStore.get(key) ?? null
  },
  setItemAsync: async (key: string, value: string) => {
    mockSecureStore.set(key, value)
  },
  deleteItemAsync: async (key: string) => {
    mockSecureStore.delete(key)
  },
}))

/** Stores a session token on the fake device, as a sign-in on an earlier launch left it. */
export function storeSession(token: string): void {
  mockSecureStore.set(SESSION_STORAGE_KEY, token)
}

/** Records on the fake device that a notification was opened, as an earlier launch left it. */
export function storeOpenedPush(id: string): void {
  mockSecureStore.set(OPENED_PUSH_STORAGE_KEY, JSON.stringify([id]))
}

const mockTappedPush = store<{ id: string; data: unknown } | null>(null)
let taps = 0

/**
 * Taps a notification that carries `data`, before the app starts or while it runs. Each is a
 * notification of its own, unless the test names one.
 */
export async function tapPush(data: unknown, id = `push-${++taps}`): Promise<void> {
  await act(async () => mockTappedPush.set({ id, data }))
}

/** Whether a tapped notification is still waiting to be opened. */
export function pushWaits(): boolean {
  return mockTappedPush.get() !== null
}

const mockPushListeners = new Set<() => void>()

/** Has a push arrive while the app is open. */
export async function receivePush(): Promise<void> {
  await act(async () => {
    for (const listener of mockPushListeners) listener()
  })
}

jest.mock('../../src/push', () => ({
  keepRegisteredForPush: () => () => {},
  registeredPushToken: async () => null,
  useTappedPush: () => {
    const { useSyncExternalStore } = require('react')
    return useSyncExternalStore(mockTappedPush.subscribe, mockTappedPush.get)
  },
  forgetTappedPush: () => mockTappedPush.set(null),
  subscribePushReceived: (listener: () => void) => {
    mockPushListeners.add(listener)
    return () => mockPushListeners.delete(listener)
  },
  setAppBadgeCount: async () => false,
}))

/** The app's marketing version, as a build would report it. */
export const APP_VERSION = '1.4.2'

jest.mock('expo-application', () => ({ nativeApplicationVersion: '1.4.2' }))

/** The origin the fake server answers on: a reserved name (RFC 2606). */
const SERVER_ORIGIN = 'https://phon.example'
process.env.EXPO_PUBLIC_PHON_API_URL = SERVER_ORIGIN

interface ServerAnswer {
  status: number
  body?: unknown
}

const serverAnswers = new Map<string, ServerAnswer | HeldRoute>()

/** A route whose requests wait for the test, as on a network that never answers. */
class HeldRoute {
  private readonly waiting: ((answer: ServerAnswer) => void)[] = []

  /** How many requests the app has sent the route since it was held. */
  get count(): number {
    return this.waiting.length
  }

  /** One request: it waits for its answer, and an abort ends it as it ends a real fetch. */
  request(signal?: AbortSignal | null): Promise<ServerAnswer> {
    return new Promise((resolve, reject) => {
      this.waiting.push(resolve)
      const abort = () => reject(new DOMException('Aborted', 'AbortError'))
      if (signal?.aborted) abort()
      signal?.addEventListener('abort', abort)
    })
  }

  /** Answers one held request, by the order the app sent them, from 0. */
  async answer(index: number, answer: ServerAnswer): Promise<void> {
    const resolve = this.waiting[index]
    if (resolve === undefined) throw new Error(`The app sent no request ${index} to answer`)
    await act(async () => resolve(answer))
  }
}

/** Has the fake server take `METHOD /path` and answer nothing until the test does. */
export function holdServer(method: string, path: string): HeldRoute {
  const route = new HeldRoute()
  serverAnswers.set(`${method} ${path}`, route)
  return route
}

/** A request the app sent the fake server. `search` is its query, `body` what its JSON body holds. */
export interface ServerRequest {
  route: string
  search: string
  body: unknown
  headers: Headers
}

/** Every request the app sent the fake server in this test file, in order. */
export const serverRequests: ServerRequest[] = []

/**
 * Has the fake server answer `METHOD /path` with a status and a JSON body. A route no test
 * answered fails as an unreachable server does, so a call the test did not expect shows as the
 * app's own failure state rather than as a made-up answer.
 */
export function answerServer(method: string, path: string, answer: ServerAnswer): void {
  // `new Response` throws on a body with a null-body status, and the app would then report a
  // network failure, hiding the mistake in the test.
  if (answer.body !== undefined && [204, 205, 304].includes(answer.status)) {
    throw new Error(`A ${answer.status} answer to ${method} ${path} carries no body`)
  }
  serverAnswers.set(`${method} ${path}`, answer)
}

globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url)
  const method = init?.method ?? (input instanceof Request ? input.method : 'GET')
  if (url.origin === SERVER_ORIGIN) {
    serverRequests.push({
      route: `${method} ${url.pathname}`,
      search: url.search,
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      headers: new Headers(init?.headers),
    })
  }
  const found =
    url.origin === SERVER_ORIGIN ? serverAnswers.get(`${method} ${url.pathname}`) : undefined
  const answer = found instanceof HeldRoute ? await found.request(init?.signal) : found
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

type UrlListener = (event: { url: string }) => void | Promise<void>

const urlListeners = new Set<UrlListener>()

/**
 * Lets links reach the running app. `expo-router/testing-library` mocks expo-linking with an
 * `addEventListener` that drops every listener, and it registers that mock only when a test file
 * imports it, after this file runs, so `startApp` calls this before each render. It replaces the
 * one function on the mock, and the router's own `url` subscription, which runs
 * `app/+native-intent`'s `redirectSystemPath` with `initial: false`, then hears `openLink`.
 */
export function hearLinks(): void {
  const linkingMock = jest.requireMock<typeof ExpoLinking>('expo-linking')
  linkingMock.addEventListener = ((_type: 'url', listener: UrlListener) => {
    urlListeners.add(listener)
    return { remove: () => urlListeners.delete(listener) }
  }) as typeof ExpoLinking.addEventListener
}

/** Opens `url` while the app runs, as the phone does when a link or an auth session returns. */
export async function openLink(url: string): Promise<void> {
  await act(async () => {
    for (const listener of urlListeners) await listener({ url })
  })
}

let mockAlertAnswer: string | null = null

/**
 * Sets the button the person taps on the next alert, by its text. After that alert, and until a
 * test says otherwise, the person taps none, as when the alert is dismissed.
 */
export function alertAnswers(buttonText: string): void {
  mockAlertAnswer = buttonText
}

jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons?: AlertButton[]) => {
  const answer = mockAlertAnswer
  mockAlertAnswer = null
  buttons?.find((button) => button.text === answer)?.onPress?.()
})

/** Resets all router test fakes between tests so multiple flows can share a Jest suite. */
export function resetFakes(): void {
  mockSecureStore.clear()
  mockSecureStoreReads.length = 0
  serverAnswers.clear()
  serverRequests.length = 0
  urlListeners.clear()
  mockPlanningCenterAnswer = 'cancel'
  mockAlertAnswer = null
  mockTappedPush.set(null)
  ;(globalThis.fetch as jest.Mock).mockClear()
}
