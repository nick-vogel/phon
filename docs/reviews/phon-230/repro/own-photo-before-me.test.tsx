import type { Message } from '@phon/api-types'
import { fetch as expoFetch } from 'expo/fetch'
import { act, waitFor } from 'expo-router/testing-library'
import { sendImage } from '../../../../apps/app/src/api/images'
import { message } from '../../../../apps/app/test/fixtures'
import { installChannelSocket } from '../../../../apps/app/test/router/channel-socket'
import { layOutChat } from '../../../../apps/app/test/router/chat-layout'
import { answerServer, holdServer } from '../../../../apps/app/test/router/fakes'
import { MEMBER, signIn } from '../../../../apps/app/test/router/signed-in'
import { startApp } from '../../../../apps/app/test/router/start-app'

const mockFiles = new Map<string, string>()
const mockFolders = new Set<string>()
const mockDownloads: string[] = []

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
      const held = mockFiles.get(this.uri)
      if (held === undefined) throw new Error(`${this.uri} is not there`)
      const folder = to.uri.slice(0, to.uri.lastIndexOf('/'))
      if (!mockFolders.has(folder)) throw new Error(`${folder} is not there`)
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

const A = 'file:///picked/a.jpg'
const FLAGS = { teamAnnouncement: false, urgent: false }
const uploads: { answer: (response: Response) => void; lose: () => void }[] = []

const wait = (ms: number) => act(async () => jest.advanceTimersByTimeAsync(ms))

const ownMessage = (id: string): Message =>
  message({
    id: `message-${id}`,
    authorId: MEMBER.personId,
    body: '',
    image: { id, contentType: 'image/jpeg' },
  })

beforeEach(() => {
  jest.useFakeTimers()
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

test('a photo posted while GET /me is still pending uses the phone file without downloading', async () => {
  const socket = installChannelSocket()
  await signIn()
  const meRoute = holdServer('GET', '/me')
  answerServer('GET', '/channels/channel-1/messages', {
    status: 200,
    body: { messages: [], authors: [] },
  })
  answerServer('GET', '/channels/channel-1/people', {
    status: 200,
    body: { people: [] },
  })

  await startApp({ initialUrl: '/channels/channel-1' })

  const posting = sendImage('channel-1', { uri: A }, '', FLAGS)
  await wait(0)
  expect(uploads).toHaveLength(1)

  await socket.deliver({ type: 'message', message: ownMessage('img-before-me') })
  await wait(0)

  await waitFor(() => expect(uploads.length).toBeGreaterThan(0))
  await act(async () =>
    uploads[0]?.answer(
      new Response(JSON.stringify({ message: ownMessage('img-before-me') }), { status: 201 }),
    ),
  )
  await posting
  await meRoute.answer(0, { status: 200, body: MEMBER })
  await layOutChat()

  expect(mockDownloads).toEqual([])
  expect(mockFiles.get('file:///cache/images/img-before-me.jpg')).toBe('photo A')
})
