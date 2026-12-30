import { fetch as expoFetch } from 'expo/fetch'
import { forgetImages, localImage, sendImage } from '../../../../apps/app/src/api/images'
import { clearSession, saveSession } from '../../../../apps/app/src/api/session'

const mockFiles = new Map<string, string>()
const mockDirs = new Set<string>()
const mockDownloads: { url: string; headers?: Record<string, string> }[] = []

jest.mock('expo-file-system', () => {
  class Directory {
    readonly uri: string
    constructor(parent: string, name: string) {
      this.uri = `${parent}/${name}`
    }
    get exists() {
      return mockDirs.has(this.uri)
    }
    create() {
      mockDirs.add(this.uri)
    }
    delete() {
      mockDirs.delete(this.uri)
      for (const uri of mockFiles.keys()) {
        if (uri.startsWith(`${this.uri}/`)) mockFiles.delete(uri)
      }
    }
  }
  class File {
    readonly uri: string
    readonly type = 'image/jpeg'
    constructor(parent: Directory | string, name?: string) {
      this.uri = typeof parent === 'string' ? parent : `${parent.uri}/${name}`
    }
    get name() {
      return this.uri.split('/').at(-1)
    }
    get exists() {
      return mockFiles.has(this.uri)
    }
    async bytes() {
      return new Uint8Array([0xff, 0xd8, 0xff, 0xe0])
    }
    static async downloadFileAsync(
      url: string,
      destination: File,
      options?: { headers?: Record<string, string> },
    ) {
      mockDownloads.push({ url, headers: options?.headers })
      mockFiles.set(destination.uri, `downloaded ${url.split('/').at(-1)}`)
      return destination
    }
    async copy(to: File) {
      const parent = to.uri.slice(0, to.uri.lastIndexOf('/'))
      if (!mockDirs.has(parent)) throw new Error(`Destination directory ${parent} does not exist`)
      const held = mockFiles.get(this.uri)
      if (held === undefined) throw new Error(`${this.uri} is not there`)
      mockFiles.set(to.uri, held)
    }
    async move(to: File) {
      await this.copy(to)
      this.delete()
    }
    delete() {
      mockFiles.delete(this.uri)
    }
  }
  return { Directory, File, Paths: { cache: 'file:///cache' } }
})

jest.mock('expo/fetch', () => ({ fetch: jest.fn() }))

const FLAGS = { teamAnnouncement: false, urgent: false }
const A = 'file:///picked/a.jpg'
const uploads: { answer: (id: string) => void; lose: () => void }[] = []

beforeEach(async () => {
  jest.useFakeTimers()
  jest.mocked(expoFetch).mockImplementation(
    () =>
      new Promise((resolve, reject) => {
        uploads.push({
          answer: (id: string) =>
            resolve(
              new Response(
                JSON.stringify({
                  message: {
                    id: `msg-${id}`,
                    channelId: 'channel-1',
                    authorId: 'person-1',
                    body: '',
                    createdAt: '2026-12-30T00:00:00Z',
                    image: { id, contentType: 'image/jpeg' },
                    reactions: [],
                    mentions: [],
                  },
                }),
                { status: 201 },
              ) as never,
            ),
          lose: () => reject(new Error('The connection dropped')),
        })
      }),
  )
  mockFiles.set(A, 'photo A')
  await saveSession('session-1')
})

afterEach(async () => {
  for (const { lose } of uploads.splice(0)) lose()
  await jest.advanceTimersByTimeAsync(0)
  mockFiles.clear()
  mockDirs.clear()
  mockDownloads.length = 0
  await clearSession()
})

test('does not download under the next session when forgetImages deletes the cache dir before the upload answers', async () => {
  void sendImage('channel-1', { uri: A }, '', FLAGS).catch(() => {})
  await jest.advanceTimersByTimeAsync(0)

  const loading = localImage('channel-1', { id: 'img-1a', contentType: 'image/jpeg' }, true).catch(
    (error) => String(error),
  )
  await clearSession()
  forgetImages()
  await saveSession('session-2')

  uploads[0]?.answer('img-1a')
  await jest.advanceTimersByTimeAsync(0)
  await loading

  expect(mockDownloads).toEqual([])
})

test('does not download under the next session when the upload fails after the session ended', async () => {
  void sendImage('channel-1', { uri: A }, '', FLAGS).catch(() => {})
  await jest.advanceTimersByTimeAsync(0)

  const loading = localImage('channel-1', { id: 'img-1b', contentType: 'image/jpeg' }, true).catch(
    (error) => String(error),
  )
  await clearSession()
  forgetImages()
  await saveSession('session-2')

  uploads[0]?.lose()
  await jest.advanceTimersByTimeAsync(0)
  await loading

  expect(mockDownloads).toEqual([])
})

test('does not copy an ended session upload into the next session cache', async () => {
  void sendImage('channel-1', { uri: A }, '', FLAGS).catch(() => {})
  await jest.advanceTimersByTimeAsync(0)

  await clearSession()
  forgetImages()
  await saveSession('session-2')

  const loading = localImage('channel-1', { id: 'img-1c', contentType: 'image/jpeg' }, true)
  await jest.advanceTimersByTimeAsync(0)
  uploads[0]?.answer('img-1c')
  await jest.advanceTimersByTimeAsync(0)
  const uri = await loading

  expect(mockFiles.get(uri)).toBe('downloaded img-1c')
})

test('does not stall the next session own photos on a hanging upload from the ended session', async () => {
  void sendImage('channel-1', { uri: A }, '', FLAGS).catch(() => {})
  await jest.advanceTimersByTimeAsync(0)

  await clearSession()
  forgetImages()
  await saveSession('session-2')

  const loading = localImage('channel-1', { id: 'img-u2-old', contentType: 'image/jpeg' }, true)
  await jest.advanceTimersByTimeAsync(0)

  expect(mockDownloads).toHaveLength(1)
  await jest.advanceTimersByTimeAsync(2000)
  await loading
})
