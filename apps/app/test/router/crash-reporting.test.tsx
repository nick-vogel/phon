import * as Sentry from '@sentry/react-native'
import { startCrashReporting } from '../../src/crash-reporting'

/**
 * Crash reporting through the real Sentry SDK, which sends each report with the global `fetch`
 * here because Jest has no native SDK. `fakes.ts` replaces that `fetch` and records every call, so
 * the report is read from the request it made. A phone sends through the native SDK instead, which
 * the crash drill in a preview build covers (phon#47). A crash in native code never passes
 * `beforeSend`, and nothing here or in the drill observes one.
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

it('starts crash reporting only in a build that carries a DSN', () => {
  startCrashReporting()
  expect(Sentry.getClient()).toBeUndefined()

  process.env.EXPO_PUBLIC_GLITCHTIP_DSN = TEST_DSN
  startCrashReporting()
  expect(Sentry.getClient()?.getDsn()?.host).toBe('glitchtip.example')
})

describe('a report from a build with a DSN', () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_GLITCHTIP_DSN = TEST_DSN
    startCrashReporting()
    Sentry.getIsolationScope().clear()
    Sentry.getCurrentScope().clear()
    ;(globalThis.fetch as jest.Mock).mockClear()
  })

  it('names no one: not the person, their device, or anyone whose ID a path holds', async () => {
    Sentry.setUser({ id: 'person-1', email: 'jamie@example.com', username: 'Jamie Rivera' })
    Sentry.setContext('device', { name: "Jamie's iPhone", model: 'iPhone17,1' })
    Sentry.addBreadcrumb({
      category: 'xhr',
      type: 'http',
      data: { method: 'PUT', status_code: 500, url: 'https://phon.example/people/4821/role' },
    })
    Sentry.captureException(new Error('/people/4821/role answered 500'))
    await Sentry.flush()

    const [report, ...more] = sentReports()
    expect(more).toHaveLength(0)
    expect(report?.user).toBeUndefined()
    expect(report?.contexts).toMatchObject({ device: { model: 'iPhone17,1' } })
    expect(report?.exception).toMatchObject({
      values: [{ value: '/people/:id/role answered 500' }],
    })
    expect(report?.breadcrumbs).toEqual([
      expect.objectContaining({
        data: expect.objectContaining({ url: 'https://phon.example/people/:id/role' }),
      }),
    ])
    expect(JSON.stringify(report)).not.toMatch(/Jamie|jamie@|person-1|4821/)
  })

  it('carries nothing a person wrote or searched for', async () => {
    Sentry.addBreadcrumb({ category: 'console', message: 'see you at rehearsal' })
    Sentry.setExtra('draft', 'bring the birthday cake')
    Sentry.addBreadcrumb({
      category: 'xhr',
      type: 'http',
      data: { method: 'GET', status_code: 500, url: 'https://phon.example/gifs?q=birthday%20cake' },
    })
    Sentry.captureException(new Error('/gifs?q=birthday%20cake&page=1 answered 500'))
    Sentry.captureMessage('/gifs?q=birthday%20cake could not be read')
    await Sentry.flush()

    // The scope's breadcrumbs are the ones the native SDK copies, for a crash in native code.
    expect(
      Sentry.getIsolationScope()
        .getScopeData()
        .breadcrumbs.map((b) => b.category),
    ).toEqual(['xhr'])
    const [error, message, ...more] = sentReports()
    expect(more).toHaveLength(0)
    expect(error?.exception).toMatchObject({
      values: [{ type: 'Error', value: '/gifs answered 500' }],
    })
    expect(error?.breadcrumbs).toEqual([
      expect.objectContaining({
        category: 'xhr',
        data: { method: 'GET', status_code: 500, url: 'https://phon.example/gifs' },
      }),
    ])
    expect(message?.message).toBe('/gifs could not be read')
    expect(JSON.stringify([error, message])).not.toMatch(/rehearsal|birthday/)
  })
})
