import type { Message } from '@phon/api-types'
import { fetch as expoFetch } from 'expo/fetch'
import { act, waitFor } from 'expo-router/testing-library'
import { forgetImages, localImage, sendImage } from '../../../../apps/app/src/api/images'
import { clearSession, saveSession } from '../../../../apps/app/src/api/session'
import { message } from '../../../../apps/app/test/fixtures'
import { MEMBER } from '../../../../apps/app/test/router/signed-in'

const mockFiles = new Map<string, string>()
const mockFolders = new Set<string>()
const mockDownloads: string[] = []
let mockCopyHook: (() => Promise<void>) | null = null

jest.mock('expo-file-system', () => {
  class Directory {
    readonly uri: string
    constructor(parent: string, name: string) {
      this.uri = `${parent}/${name}`
    }
    get exists() {
      return mockFolders.has(this.uri)
    }
    create() {
      mockFolders.add(this.uri)
    }
    delete() {
      mockFolders.delete(this.uri)
      for (const uri of [...mockFiles.keys()]) {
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
    static async downloadFileAsync(url: string, destination: File) {
      mockDownloads.push(url)
      mockFiles.set(destination.uri, `downloaded ${url.split('/').at(-1)}`)
      return destination
    }
    async copy(to: File) {
      if (mockCopyHook) await mockCopyHook()
      const held = mockFiles.get(this.uri)
      if (held === undefined) throw new Error(`${this.uri} is not there`)
      const folder = to.uri.slice(0, to.uri.lastIndexOf('/'))
      if (!mockFolders.has(folder)) throw new Error(`${folder} is not there`)
      mockFiles.set(to.uri, held)
    }
    async move(to: File) {
      const held = mockFiles.get(this.uri)
      if (held === undefined) throw new Error(`${this.uri} is not there`)
      const folder = to.uri.slice(0, to.uri.lastIndexOf('/'))
      if (!mockFolders.has(folder)) throw new Error(`${folder} is not there`)
      mockFiles.set(to.uri, held)
      mockFiles.delete(this.uri)
    }
    delete() {
      mockFiles.delete(this.uri)
    }
  }
  return { Directory, File, Paths: { cache: 'file:///cache' } }
})

jest.mock('expo/fetch', () => ({ fetch: jest.fn() }))

const A = 'file:///picked/a.jpg'
const FLAGS = { teamAnnouncement: false, urgent: false }
const uploads: { answer: (response: Response) => void; lose: () => void }[] = []

const wait = (ms: number) => act(async () => jest.advanceTimersByTimeAsync(ms))

const picture = (id: string) => ({ id, contentType: 'image/jpeg' })

const ownMessage = (id: string): Message =>
  message({ id: `message-${id}`, authorId: MEMBER.personId, body: '', image: picture(id) })

beforeEach(() => {
  jest.useFakeTimers()
  mockCopyHook = null
  jest.mocked(expoFetch).mockImplementation(
    () =>
      new Promise((resolve, reject) => {
        uploads.push({
          answer: resolve as unknown as (response: Response) => void,
          lose: () => reject(new Error('The connection dropped')),
        })
      }),
  )
  mockFiles.set(A, 'photo A')
})

afterEach(async () => {
  for (const { lose } of uploads.splice(0)) lose()
  await wait(0)
  mockFiles.clear()
  mockFolders.clear()
  mockDownloads.length = 0
})

test('next session downloads the image when the prior session copy is still in flight', async () => {
  await saveSession('session-1')
  let finishCopy = () => {}
  mockCopyHook = () =>
    new Promise<void>((resolve) => {
      finishCopy = resolve
    })

  const posting = sendImage('channel-1', { uri: A }, '', FLAGS)
  await wait(0)
  const last = localImage('channel-1', picture('img-race'), true).catch(
    (error: Error) => `ERR:${error.message}`,
  )
  await waitFor(() => expect(uploads.length).toBeGreaterThan(0))
  await act(async () =>
    uploads[0]?.answer(
      new Response(JSON.stringify({ message: ownMessage('img-race') }), { status: 201 }),
    ),
  )
  await posting
  await wait(0)

  await clearSession()
  forgetImages()
  await saveSession('session-2')

  const next = localImage('channel-1', picture('img-race'), false)
  await act(async () => finishCopy())
  await wait(0)

  expect(await last).toMatch(/^ERR:/)
  expect(mockFiles.get(await next)).toBe('downloaded img-race')
  expect(mockDownloads).toHaveLength(1)
})
