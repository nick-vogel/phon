import type { UpdateRequiredRefusal } from '@phon/api-types'
import { NO_STORE } from './sign-in.ts'

/**
 * The minimum app version (phon#46). The app sends its marketing version, the native application
 * version, on every request and on the channel socket's upgrade. Below the minimum, the Worker
 * answers 426 before any route runs, and the app shows its update screen.
 */

/** `APP_VERSION_HEADER` in `apps/app/src/api/app-version.ts`, and the two must stay the same. */
export const APP_VERSION_HEADER = 'Phon-App-Version'

/**
 * A semver version: its major, minor and patch numbers and its pre-release identifiers, each as
 * written. Build metadata is dropped, since it plays no part in precedence.
 */
export interface AppVersion {
  core: [string, string, string]
  preRelease: string[]
}

/** The ECMAScript regular expression semver.org suggests for a SemVer 2.0.0 string. */
const SEMVER =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/

/** A version as semver reads it, or null when the text is not a semver version. */
export function parseAppVersion(text: string): AppVersion | null {
  const match = SEMVER.exec(text)
  if (match === null) return null
  const [, major, minor, patch, preRelease] = match as unknown as [
    string,
    string,
    string,
    string,
    string | undefined,
  ]
  return {
    core: [major, minor, patch],
    preRelease: preRelease === undefined ? [] : preRelease.split('.'),
  }
}

/** Below zero when `a` comes before `b` in semver precedence, zero when equal, above when after. */
export function compareAppVersions(a: AppVersion, b: AppVersion): number {
  for (let i = 0; i < 3; i++) {
    const order = compareNumbers(a.core[i] as string, b.core[i] as string)
    if (order !== 0) return order
  }
  // A pre-release comes before its release.
  if (a.preRelease.length === 0 || b.preRelease.length === 0) {
    return b.preRelease.length - a.preRelease.length
  }
  for (let i = 0; i < Math.min(a.preRelease.length, b.preRelease.length); i++) {
    const order = compareIdentifiers(a.preRelease[i] as string, b.preRelease[i] as string)
    if (order !== 0) return order
  }
  return a.preRelease.length - b.preRelease.length
}

/**
 * Two numbers as semver writes them, with no leading zero, compared by length and then digit by
 * digit, so a number past JavaScript's safe integers still compares right.
 */
function compareNumbers(a: string, b: string): number {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)
}

const NUMERIC = /^\d+$/

/** Pre-release identifiers: numbers numerically, before any text, and text in ASCII order. */
function compareIdentifiers(a: string, b: string): number {
  const aNumeric = NUMERIC.test(a)
  const bNumeric = NUMERIC.test(b)
  if (aNumeric && bNumeric) return compareNumbers(a, b)
  if (aNumeric !== bNumeric) return aNumeric ? -1 : 1
  return a < b ? -1 : a > b ? 1 : 0
}

/**
 * Answers 426 `update-required` to a request from an app below `minimum`, or null when the request
 * may go on. With no minimum, no header, or a header that does not parse as semver, it goes on:
 * curl, Planning Center's OAuth redirects and a malformed client are never locked out by accident.
 */
export function refuseOutdatedApp(request: Request, minimum: AppVersion | null): Response | null {
  if (minimum === null) return null
  const header = request.headers.get(APP_VERSION_HEADER)
  const version = header === null ? null : parseAppVersion(header)
  if (version === null || compareAppVersions(version, minimum) >= 0) return null
  return Response.json({ problem: 'update-required' } satisfies UpdateRequiredRefusal, {
    status: 426,
    headers: NO_STORE,
  })
}
