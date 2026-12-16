import { fetch as expoFetch } from 'expo/fetch'
import { File } from 'expo-file-system'
import { APP_VERSION } from './fakes'

// A posted image downloads through `expo-file-system`, and a photo upload goes through `expo/fetch`
// rather than global `fetch`, so these tests answer both modules directly (failing as
// expo-file-system 58 fails a 426 on iOS, and answering 426 on upload).
// What these tests cannot observe: a real download or a real multipart upload, which the Simulator
// walk (including phon#13) covers.
// Each test runs in `jest.isolateModules` so `update-required.ts` keeps its production one-way
// latch with no test-only reset hook in shipped code.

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

describe('native image client app-version header and 426 handling', () => {
  beforeEach(() => {
    jest.mocked(File.downloadFileAsync).mockReset()
    jest.mocked(expoFetch).mockReset()
  })

  test('an image download carries the app version, and its 426 shows the app must be updated', async () => {
    const refused = new Error('Unable to download a file: response has status 426')
    jest.mocked(File.downloadFileAsync).mockRejectedValue(refused)

    let localImage!: typeof import('../../src/api/images').localImage
    let isUpdateRequired!: typeof import('../../src/update-required').isUpdateRequired
    jest.isolateModules(() => {
      ;({ localImage } = require('../../src/api/images'))
      ;({ isUpdateRequired } = require('../../src/update-required'))
    })

    expect(isUpdateRequired()).toBe(false)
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

    let postImage!: typeof import('../../src/api/client').postImage
    let isUpdateRequired!: typeof import('../../src/update-required').isUpdateRequired
    jest.isolateModules(() => {
      ;({ postImage } = require('../../src/api/client'))
      ;({ isUpdateRequired } = require('../../src/update-required'))
    })

    expect(isUpdateRequired()).toBe(false)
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
