import * as SecureStore from 'expo-secure-store'
import { store, useStore } from '../store'
import { unfinishedSignOuts } from './unfinished-sign-outs'

/**
 * The one place the app keeps its Phon session. Every server call reads the token from here.
 *
 * The token lives in the platform's secure storage (the Keychain on iOS, the Keystore on Android)
 * and in memory. `loadSession()` reads it once at startup; after that every read is synchronous.
 */

/** The secure storage key the session token is kept under. */
export const SESSION_STORAGE_KEY = 'phon.session'

export interface SessionState {
  /** False until the stored session has been read at startup. */
  loaded: boolean
  token: string | null
}

const state = store<SessionState>({ loaded: false, token: null })
let loading: Promise<void> | null = null

/** The sessions a sign-out on this phone has left to finish. */
export const signOutsToFinish = unfinishedSignOuts(SecureStore)

/**
 * Reads the stored session once. A store that cannot be read counts as signed out, and so does a
 * session the person signed out of that is still stored. Nothing is deleted here, so a good session
 * is back at the next start that can read both.
 */
export function loadSession(): Promise<void> {
  if (loading === null) {
    loading = Promise.all([
      SecureStore.getItemAsync(SESSION_STORAGE_KEY).catch(() => null),
      signOutsToFinish.list().catch(() => null),
    ]).then(([stored, signedOut]) => {
      // A sign-in that finished while the store was being read wins over what was stored.
      if (state.get().loaded) return
      const over =
        stored === null || stored === '' || signedOut === null || signedOut.includes(stored)
      state.set({ loaded: true, token: over ? null : stored })
    })
  }
  return loading
}

/** Keeps a new session, in memory now and in secure storage. */
export async function saveSession(token: string): Promise<void> {
  state.set({ loaded: true, token })
  await SecureStore.setItemAsync(SESSION_STORAGE_KEY, token)
}

/**
 * Forgets the session. With a token, it forgets the session only while that is still the current
 * one, so a refusal of an old session never signs out a newer one.
 */
export async function clearSession(token?: string): Promise<void> {
  if (token !== undefined && token !== state.get().token) return
  state.set({ loaded: true, token: null })
  await SecureStore.deleteItemAsync(SESSION_STORAGE_KEY)
}

/**
 * Deletes a session the phone still stores after its sign-out, and no other: a start that could not
 * read the store shows no one signed in, though a good session may be in it. Answers whether it is
 * gone. While someone is signed in the store is theirs to write, so nothing is deleted.
 */
export async function forgetStoredSession(token: string): Promise<boolean> {
  if ((await SecureStore.getItemAsync(SESSION_STORAGE_KEY)) !== token) return true
  if (state.get().token !== null) return false
  await SecureStore.deleteItemAsync(SESSION_STORAGE_KEY)
  return true
}

/** Calls `listener` whenever the session changes. Returns the unsubscribe. */
export const subscribeSession = state.subscribe

/** The current session, for a component that shows or hides screens by it. */
export function useSession(): SessionState {
  return useStore(state)
}

/** The current bearer token, or null when signed out. */
export function bearerToken(): string | null {
  return state.get().token
}

/** The church a session is for: the server makes a token as `<churchId>.<secret>`. */
export function churchOf(token: string): string {
  return token.slice(0, token.lastIndexOf('.'))
}

/** The `Authorization` header for the current token, or no header when there is none. */
export function authorizationHeader(): Record<string, string> {
  const token = bearerToken()
  return token === null ? {} : { Authorization: `Bearer ${token}` }
}
