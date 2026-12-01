import path from 'node:path'
import { type RenderRouterOptions, renderRouter } from 'expo-router/testing-library'

const APP_DIRECTORY = path.resolve(__dirname, '../../app')

/**
 * Starts the real app: its root layout and every screen in `app/`, on the fakes in `./fakes.ts`.
 *
 * `initialUrl` stands in for the link the app starts on, and it has to be a path such as
 * `/connect`. `renderRouter` reads a full URL such as `phon://connect` as host `connect` with an
 * empty path, so it starts at the root and never calls `app/+native-intent`'s
 * `redirectSystemPath`; a path reaches it, with `initial: true` (expo-router 58.0.31, tried
 * 2026-11-30). A phone hands `redirectSystemPath` the full URL, which only a direct test of that
 * function covers.
 */
export function startApp(options?: RenderRouterOptions) {
  return renderRouter(APP_DIRECTORY, options)
}
