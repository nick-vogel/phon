import * as Sentry from '@sentry/react-native'
import { startCrashReporting } from '../../src/crash-reporting'

/**
 * Crash reporting through the real Sentry SDK, which sends each report with the global `fetch`
 * here because Jest has no native SDK. `fakes.ts` replaces that `fetch` and records every call, so
 * the report is read from the request it made. A phone sends through the native SDK instead, and a
 * native crash never passes `beforeSend`: the crash drill in a preview build covers both (phon#47).
 */

/** A DSN on a reserved name (RFC 2606): the real one is in EAS only. */
const TEST_DSN = 'https://public@glitchtip.example/1'

/** The JSON of every report sent to the test DSN's host, from the requests `fetch` was given. */
function sentReports(): Record<string, unknown>[] {
  const calls = (globalThis.fetch as jest.Mock).mock.calls as [RequestInfo | URL, RequestInit?][]
  return calls
    .filter(([input]) => String(input).startsWith('https://glitchtip.example/'))
    .flatMap(([, init]) => {
      const body = init?.body
      const text = typeof body === 'string' ? body : new TextDecoder().decode(body as Uint8Array)
      // An envelope is a header line, then an item header and its payload, line by line.
      const lines = text.split('\n').filter((line) => line !== '')
      return lines.flatMap((line, at) =>
        at > 0 && JSON.parse(lines[at - 1] ?? '{}').type === 'event' ? [JSON.parse(line)] : [],
      )
    })
}

afterEach(() => {
  delete process.env.EXPO_PUBLIC_GLITCHTIP_DSN
})

afterAll(() => Sentry.close())

it('starts no crash reporting in a build without a DSN', () => {
  delete process.env.EXPO_PUBLIC_GLITCHTIP_DSN

  startCrashReporting()

  expect(Sentry.getClient()).toBeUndefined()
})

it('sends a report without the person, their device name, or what they wrote or searched', async () => {
  process.env.EXPO_PUBLIC_GLITCHTIP_DSN = TEST_DSN
  startCrashReporting()

  Sentry.setUser({ id: 'person-1', email: 'jamie@example.com', username: 'Jamie Rivera' })
  Sentry.setContext('device', { name: "Jamie's iPhone", model: 'iPhone17,1' })
  Sentry.addBreadcrumb({ category: 'console', message: 'see you at rehearsal' })
  Sentry.addBreadcrumb({
    category: 'xhr',
    type: 'http',
    data: { method: 'GET', status_code: 500, url: 'https://phon.example/gifs?q=birthday%20cake' },
  })
  Sentry.captureException(new Error('/gifs?q=birthday%20cake&page=1 answered 500'))
  await Sentry.flush()

  const [report, ...more] = sentReports()
  expect(more).toHaveLength(0)
  expect(report?.user).toBeUndefined()
  expect(report?.contexts).toMatchObject({ device: { model: 'iPhone17,1' } })
  expect(report?.exception).toMatchObject({
    values: [{ type: 'Error', value: '/gifs answered 500' }],
  })
  expect(report?.breadcrumbs).toEqual([
    expect.objectContaining({
      category: 'xhr',
      data: { method: 'GET', status_code: 500, url: 'https://phon.example/gifs' },
    }),
  ])
  expect(JSON.stringify(report)).not.toMatch(/Jamie|jamie@|person-1|rehearsal|birthday/)
})
