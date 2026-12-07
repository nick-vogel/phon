import { startApp } from '../../../../apps/app/test/router/start-app'

/**
 * `app/_layout.tsx` imports seventeen modules and then calls `startCrashReporting()`. Imports are
 * evaluated first, in order, so a module that throws while it loads stops the app before crash
 * reporting starts. `src/push` stands in for any of them here. The release bundle keeps the same
 * order: every `require` of the root layout comes before the `startCrashReporting` call.
 *
 * What this cannot observe: the report itself. Jest has no React Native fatal error handler for a
 * module that throws while it loads, and a started SDK hangs this harness: `renderRouter` turns
 * fake timers on, and outside Hermes the SDK swaps the global `Promise` for a polyfill that
 * settles through `setImmediate` (8.28.1, `patchGlobalPromise`). So `startCrashReporting` is a
 * spy here, and the test reads whether it had run when the failing module loaded.
 * `test/router/crash-reporting.test.tsx` covers what a started SDK sends.
 */
const mockStartCrashReporting = jest.fn()
const mockSeen: { startedWhenPushLoaded?: boolean } = {}

jest.mock('../../../../apps/app/src/crash-reporting', () => ({
  startCrashReporting: mockStartCrashReporting,
}))

jest.mock('../../../../apps/app/src/push', () => {
  mockSeen.startedWhenPushLoaded = mockStartCrashReporting.mock.calls.length > 0
  throw new Error('a module the root layout imports threw while loading')
})

it('crash reporting has started by the time a module the root layout imports fails to load', async () => {
  let crash: unknown
  try {
    await startApp()
  } catch (error) {
    crash = error
  }
  expect(String((crash as Error | undefined)?.message)).toContain(
    'a module the root layout imports threw while loading',
  )

  expect(mockSeen.startedWhenPushLoaded).toBe(true)
})
