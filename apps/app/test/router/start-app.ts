import path from 'node:path'
import { type RenderRouterOptions, renderRouter } from 'expo-router/testing-library'
import { hearLinks } from './fakes'

const APP_DIRECTORY = path.resolve(__dirname, '../../app')

/**
 * Starts the real app: its root layout and every screen in `app/`, on the fakes in `./fakes.ts`.
 *
 * What a router test cannot observe: a real ASWebAuthenticationSession, the Expo development
 * client (which can replay the link it was opened with on a cold start), and a release build. The
 * Simulator walk on a development build pointed at the production Worker covers them: connect the
 * sync account, cold start, sign out, connect the church (phon#7). Each router test file points
 * here for its limits.
 *
 * `initialUrl` stands in for the link the app starts on, and it has to be a path such as
 * `/connect`. `renderRouter` reads a full URL such as `phon://connect` as host `connect` with an
 * empty path, so it starts at the root and never calls `app/+native-intent`'s
 * `redirectSystemPath`; a path reaches it, with `initial: true` (expo-router 58.0.31, tried
 * 2026-11-30). A phone hands `redirectSystemPath` the full URL, which only a direct test of that
 * function covers.
 */
export function startApp(options?: RenderRouterOptions) {
  hearLinks()
  return renderRouter(APP_DIRECTORY, options)
}
