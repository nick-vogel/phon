import * as Sentry from '@sentry/react-native'
import { fetch as expoFetch } from 'expo/fetch'
import { File } from 'expo-file-system'
import { postImage } from '../../src/api/client'
import { localImage } from '../../src/api/images'
import { startCrashReporting } from '../../src/crash-reporting'
import { isUpdateRequired } from '../../src/update-required'
import { APP_VERSION } from './fakes'

// Native SDK & client tests that do not boot Expo Router (`app/`):
// 1. Crash reporting through the real Sentry SDK (PII/query scrubbing & DSN gating).
// 2. Image download (`expo-file-system`) & photo upload (`expo/fetch`) version header + 426 latch.

jest.mock('expo/fetch', () => ({ fetch: jest.fn() }))

jest.mock('expo-file-system', () => {
  class FakeFile {
    static downloadFileAsync = jest.fn()
    readonly exists = false
    readonly name = 'photo.jpg'
    readonly type = 'image/jpeg'
    async bytes() {
      return new Uint8Array([0xff, 0xd8, 0xff, 0xe0])
    }
  }
  class FakeDirectory {
    create() {}
  }
  return { File: FakeFile, Directory: FakeDirectory, Paths: { cache: 'file:///cache' } }
})

const TEST_DSN = 'https://public@glitchtip.example/1'

function sentReports(): Record<string, unknown>[] {
  const calls = (globalThis.fetch as jest.Mock).mock.calls as [RequestInfo | URL, RequestInit?][]
  return calls
    .filter(([input]) => String(input).startsWith('https://glitchtip.example/'))
    .flatMap(([, init]) => {
      const body = init?.body
      const text = typeof body === 'string' ? body : new TextDecoder().decode(body as Uint8Array)
      const lines = text.split('\n').filter((line) => line !== '')
      return lines.flatMap((line, at) =>
        at > 0 && JSON.parse(lines[at - 1] ?? '{}').type === 'event' ? [JSON.parse(line)] : [],
      )
    })
}

describe('crash reporting', () => {
  afterEach(async () => {
    delete process.env.EXPO_PUBLIC_GLITCHTIP_DSN
    await Sentry.getClient()?.close()
  })

  it('starts crash reporting only in a build that carries a DSN', () => {
    startCrashReporting()
    expect(Sentry.getClient()).toBeUndefined()

    process.env.EXPO_PUBLIC_GLITCHTIP_DSN = ''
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
        category: 'fetch',
        type: 'http',
        data: { method: 'PUT', status_code: 500, url: 'https://phon.example/people/4821/role' },
      })
      Sentry.addBreadcrumb({
        category: 'xhr',
        type: 'http',
        data: {
          method: 'GET',
          status_code: 200,
          url: 'https://phon.example/channels/c4821/messages',
        },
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
        expect.objectContaining({
          data: expect.objectContaining({ url: 'https://phon.example/channels/:id/messages' }),
        }),
      ])
      expect(JSON.stringify(report)).not.toMatch(/Jamie|jamie@|person-1|4821/)
    })

    it('carries nothing a person wrote or searched for', async () => {
      Sentry.addBreadcrumb({ category: 'console', message: 'see you at rehearsal' })
      Sentry.setExtra('draft', 'bring the birthday cake')
      Sentry.addBreadcrumb({
        category: 'fetch',
        type: 'http',
        data: {
          method: 'GET',
          status_code: 500,
          url: 'https://phon.example/gifs?q=birthday%20cake',
        },
      })
      Sentry.captureException(new Error('/gifs?q=birthday%20cake&page=1 answered 500'))
      Sentry.captureEvent({
        message: '/gifs?q=birthday%20cake could not be read',
        breadcrumbs: [{ category: 'console', message: 'the rehearsal list is empty' }],
      })
      await Sentry.flush()

      expect(
        Sentry.getIsolationScope()
          .getScopeData()
          .breadcrumbs.map((b) => b.category),
      ).toEqual(['fetch'])
      const reports = sentReports()
      expect(reports).toHaveLength(2)
      const error = reports.find((report) => report.exception !== undefined)
      const message = reports.find((report) => report.exception === undefined)
      expect(error?.exception).toMatchObject({
        values: [{ type: 'Error', value: '/gifs answered 500' }],
      })
      expect(error?.breadcrumbs).toEqual([
        expect.objectContaining({
          category: 'fetch',
          data: { method: 'GET', status_code: 500, url: 'https://phon.example/gifs' },
        }),
      ])
      expect(message?.message).toBe('/gifs could not be read')
      expect(JSON.stringify([error, message])).not.toMatch(/rehearsal|birthday/)
    })
  })
})

describe('native image client app-version header and 426 handling', () => {
  beforeEach(() => {
    jest.mocked(File.downloadFileAsync).mockReset()
    jest.mocked(expoFetch).mockReset()
  })

  test('an image download carries the app version, and its 426 shows the app must be updated', async () => {
    const refused = new Error('Unable to download a file: response has status 426')
    jest.mocked(File.downloadFileAsync).mockRejectedValue(refused)

    await expect(
      localImage('channel-1', { id: 'image-1', contentType: 'image/jpeg' }),
    ).rejects.toBe(refused)

    const [, , options] = jest.mocked(File.downloadFileAsync).mock.calls[0] ?? []
    expect(options?.headers?.['Phon-App-Version']).toBe(APP_VERSION)
    expect(isUpdateRequired()).toBe(true)
  })

  test('a photo upload carries the app version, and its 426 shows the app must be updated', async () => {
    jest
      .mocked(expoFetch)
      .mockResolvedValue(
        new Response(JSON.stringify({ problem: 'update-required' }), { status: 426 }) as never,
      )

    await expect(
      postImage('channel-1', { uri: 'file:///photo.jpg' }, '', {
        teamAnnouncement: false,
        urgent: false,
      }),
    ).rejects.toThrow()

    const [, init] = jest.mocked(expoFetch).mock.calls[0] ?? []
    expect(new Headers(init?.headers).get('Phon-App-Version')).toBe(APP_VERSION)
    expect(isUpdateRequired()).toBe(true)
  })
})
