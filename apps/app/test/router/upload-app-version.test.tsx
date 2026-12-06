import { fetch as expoFetch } from 'expo/fetch'
import { postImage } from '../../src/api/client'
import { isUpdateRequired } from '../../src/update-required'
import { APP_VERSION } from './fakes'

// A photo upload goes through `expo/fetch`, not the global `fetch` the fake server answers, so
// this test answers `expo/fetch` itself, and the picked file's bytes, which a phone's picker wrote.
// What it cannot observe: a real multipart upload, which the Simulator walk of phon#13 covers.

jest.mock('expo/fetch', () => ({ fetch: jest.fn() }))

jest.mock('expo-file-system', () => ({
  File: class {
    readonly name = 'photo.jpg'
    readonly type = 'image/jpeg'
    async bytes() {
      return new Uint8Array([0xff, 0xd8, 0xff, 0xe0])
    }
  },
}))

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
