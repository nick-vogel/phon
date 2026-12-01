import type { NativeIntent } from 'expo-router'

/**
 * The routes the Planning Center auth sessions return to the app on: `phon://sign-in` and
 * `phon://connect`, from `src/api/sign-in.ts`. The auth session reads its own return, so the
 * router never acts on one.
 */
const AUTH_RETURN_ROUTES = new Set(['sign-in', 'connect'])

/**
 * Rewrites each link before the router acts on it, without reading the session: this runs
 * outside the app's React tree. While the app runs, an auth session's return leaves the router
 * where it is. A cold start on one opens the sign-in screen; a signed-in person's guards then send
 * them on to their channels. Every other link passes through, and the layout's guards send a
 * signed-out start on a screen they may not open to the sign-in screen.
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
    if (!AUTH_RETURN_ROUTES.has(routeOf(path))) return path
    return initial ? '/sign-in' : null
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
