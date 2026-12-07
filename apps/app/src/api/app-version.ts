import * as Application from 'expo-application'
import { requireUpdate } from '../update-required'
import { authorizationHeader } from './session'

/**
 * The request header that carries the app's version to the Worker (phon#46). It is
 * `APP_VERSION_HEADER` in `apps/server/src/app-version.ts`, and the two must stay the same.
 */
export const APP_VERSION_HEADER = 'Phon-App-Version'

/**
 * The app's version header: its marketing version, the native application version, which the
 * Worker compares with its minimum. It is `version` in app.json at build time, which iOS keeps as
 * `CFBundleShortVersionString` and Android as `versionName`. No header where the platform has no
 * version, which the Worker lets through.
 */
export function appVersionHeader(): Record<string, string> {
  const version = Application.nativeApplicationVersion
  return version === null ? {} : { [APP_VERSION_HEADER]: version }
}

/**
 * The headers of a request to the Worker that does not go through `serverFetch`, such as the
 * channel socket's upgrade: the session and the app's version.
 */
export function serverHeaders(): Record<string, string> {
  return { ...authorizationHeader(), ...appVersionHeader() }
}

/** Notes a 426 from the Worker as the app-wide update-required state, and answers the response. */
export function noteUpdateRequired<R extends { status: number }>(response: R): R {
  if (response.status === 426) requireUpdate()
  return response
}

/**
 * `fetch`, for a request to the Worker: it sends the app's version header, and a 426 answer sets
 * the update-required state. Every server call the app makes with `fetch` goes through it.
 */
export async function serverFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  for (const [name, value] of Object.entries(appVersionHeader())) headers.set(name, value)
  return noteUpdateRequired(await fetch(url, { ...init, headers }))
}
