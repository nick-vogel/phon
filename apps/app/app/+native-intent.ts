import type { NativeIntent } from 'expo-router'
import { crashDrillOn, crashTheApp } from '../src/crash-drill.ts'

/**
 * The routes the Planning Center auth sessions return to the app on: `phon://sign-in` and
 * `phon://connect`, from `src/api/sign-in.ts`. The auth session reads its own return, so the
 * router never acts on one.
 */
const AUTH_RETURN_ROUTES = new Set(['sign-in', 'connect'])

/**
 * The routes a cold start never opens as the stack's root: the auth session returns, and the email
 * code sign-in screen, which only ever opens on top of the sign-in screen so its Back leads there.
 */
const SIGN_IN_FIRST_ROUTES = new Set([...AUTH_RETURN_ROUTES, 'email-sign-in'])

/** The link that crashes a build with the crash drill on: `phon://crash-drill` (`src/crash-drill.ts`). */
const CRASH_DRILL_ROUTE = 'crash-drill'

/**
 * Rewrites each link before the router acts on it, without reading the session: this runs
 * outside the app's React tree. While the app runs, an auth session's return leaves the router
 * where it is. A cold start on one, or on the email code sign-in screen, opens the sign-in screen;
 * a signed-in person's guards then send them on to their channels. Every other link passes
 * through, and the layout's guards send a signed-out start on a screen they may not open to the
 * sign-in screen.
 *
 * Expo Router (58.0.31) hands this the full URL on a phone, such as `phon://connect?code=…`, and
 * a path such as `/connect` under `renderRouter`. It calls this with `initial: true` for the link
 * the app starts on, and treats a `null` answer as no navigation at all.
 */
export const redirectSystemPath: NonNullable<NativeIntent['redirectSystemPath']> = ({
  path,
  initial,
}) => {
  try {
    const route = routeOf(path)
    if (route === CRASH_DRILL_ROUTE && crashDrillOn()) {
      crashTheApp()
      return initial ? '/' : null
    }
    if (initial) return SIGN_IN_FIRST_ROUTES.has(route) ? '/sign-in' : path
    return AUTH_RETURN_ROUTES.has(route) ? null : path
  } catch (error) {
    // Expo Router's docs warn that a throw here can crash the app, and that `path` may be
    // neither a path nor a URL. The root path is safe: the layout's guards decide from there.
    console.error('Phon could not read an incoming link', error)
    return '/'
  }
}

/** The route a link names: `connect` for `phon://connect?code=…`, `phon:///connect` or `/connect`. */
function routeOf(link: string): string {
  const withoutScheme = link.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')
  return (withoutScheme.split(/[?#]/)[0] ?? '').replace(/^\/+|\/+$/g, '')
}
