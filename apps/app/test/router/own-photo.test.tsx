import type { Gif, GifSearchResults, Message } from '@phon/api-types'
import { fetch as expoFetch } from 'expo/fetch'
import { act, fireEvent, screen, waitFor } from 'expo-router/testing-library'
import { forgetImages, localImage, sendImage } from '../../src/api/images'
import { clearSession, saveSession } from '../../src/api/session'
import { message } from '../fixtures'
import { installChannelSocket } from './channel-socket'
import { layOutChat } from './chat-layout'
import { answerServer } from './fakes'
import { MEMBER, signIn } from './signed-in'
import { startApp } from './start-app'

// The sender's own photo or GIF, shown from the file this phone sent (phon#230), on a fake file
// system that knows what each file holds. What these tests cannot observe: the phones' own copy, the
// chat library's photo menu, whose buttons Jest cannot press, and the order in which a real network brings the message and the answer.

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

const FLAGS = { teamAnnouncement: false, urgent: false }
const A = 'file:///picked/a.jpg'
const B = 'file:///picked/b.jpg'

/** The uploads the app has sent, in order, each waiting for the test. */
const uploads: { answer: (response: Response) => void; lose: () => void }[] = []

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
  mockFiles.set(B, 'photo B')
})

afterEach(async () => {
  // `src/api/images.ts` holds an upload that still runs, the next test's included.
  for (const { lose } of uploads.splice(0)) lose()
  await wait(0)
  mockFiles.clear()
  mockFolders.clear()
  mockDownloads.length = 0
})

const picture = (id: string) => ({ id, contentType: 'image/jpeg' })

/** The member's own message with the image `id`, as the live frame and the answer both carry it. */
const ownMessage = (id: string): Message =>
  message({ id: `message-${id}`, authorId: MEMBER.personId, body: '', image: picture(id) })

const wait = (ms: number) => act(async () => jest.advanceTimersByTimeAsync(ms))

/** The server answers the upload the app sent in this place, from 0, as posted with this image. */
async function answer(index: number, id: string) {
  await waitFor(() => expect(uploads.length).toBeGreaterThan(index))
  await act(async () =>
    uploads[index]?.answer(
      new Response(JSON.stringify({ message: ownMessage(id) }), { status: 201 }),
    ),
  )
}

/** What the file that the app shows for an image holds. */
const shown = async (uri: Promise<string>) => mockFiles.get(await uri)

/** Sends a file, up to where its bytes are on their way. `ended` is how its post ended. */
async function send(uri: string, channelId = 'channel-1') {
  const before = uploads.length
  const ended = sendImage(channelId, { uri }, '', FLAGS).then(
    () => 'posted',
    () => 'failed',
  )
  await wait(0)
  expect(uploads).toHaveLength(before + 1)
  return { ended }
}

test('a picked GIF shows its own file, its message ahead of the answer', async () => {
  const file = { url: 'https://gifs.example/wave.gif', width: 220, height: 220 }
  const gif: Gif = { id: 'wave', title: 'A wave GIF', preview: file, send: file }
  answerServer('GET', '/gifs/trending', {
    status: 200,
    body: { gifs: [gif], page: 1, hasNext: false } satisfies GifSearchResults,
  })
  const socket = installChannelSocket()
  await signIn({ me: { ...MEMBER, flags: { ops_gif_search: true } } })
  await startApp({ initialUrl: '/channels/channel-1' })
  await layOutChat()

  await fireEvent.press(screen.getByRole('button', { name: 'Add a GIF' }))
  await fireEvent.press(await screen.findByRole('imagebutton', { name: 'A wave GIF' }))
  await waitFor(() => expect(uploads).toHaveLength(1))
  await socket.deliver({ type: 'message', message: ownMessage('image-gif') })
  await answer(0, 'image-gif')
  await layOutChat()

  const inTheChat = screen.container
    .queryAll((element) => element.type === 'Image')
    .flatMap((image) => mockFiles.get(image.props.source?.uri) ?? [])
  expect(inTheChat).toEqual(['downloaded wave.gif'])
  expect(mockDownloads).toEqual([file.url])
})

describe('the file of a posted image', () => {
  beforeEach(() => saveSession('test-session'))

  const load = (id: string, own = true) => localImage('channel-1', picture(id), own)

  async function changePerson() {
    await clearSession()
    forgetImages()
    await saveSession('next-session')
  }

  test('is there once the answer comes, for a message that comes after it', async () => {
    const { ended } = await send(A)
    await answer(0, 'image-1')

    expect(await ended).toBe('posted')
    expect(await shown(load('image-1'))).toBe('photo A')
    expect(mockDownloads).toEqual([])
    expect(mockFiles.get(A)).toBe('photo A')
  })

  test('is its own when two uploads run at once and are answered in the other order', async () => {
    await send(A)
    await send(B)
    const first = load('image-a')
    const second = load('image-b')

    await answer(1, 'image-b')
    expect(await shown(second)).toBe('photo B')
    await answer(0, 'image-a')

    expect(await shown(first)).toBe('photo A')
    expect(mockDownloads).toEqual([])
  })

  test('is downloaded as soon as the upload fails', async () => {
    const { ended } = await send(A)
    const loading = load('image-1')
    await wait(0)
    expect(mockDownloads).toEqual([])

    await act(async () => uploads[0]?.lose())

    expect(await ended).toBe('failed')
    expect(await shown(loading)).toBe('downloaded image-1')
  })

  test('is downloaded once no answer has come for 2 seconds, and a later answer changes nothing', async () => {
    const { ended } = await send(A)
    const loading = load('image-1')
    await wait(1999)
    expect(mockDownloads).toEqual([])

    await wait(1)
    expect(await shown(loading)).toBe('downloaded image-1')
    await answer(0, 'image-1')

    expect(await ended).toBe('posted')
    expect(await shown(load('image-1'))).toBe('downloaded image-1')
    expect(mockDownloads).toHaveLength(1)
  })

  test('is downloaded when the sent file cannot be copied, and the post still succeeds', async () => {
    const { ended } = await send(A)
    const loading = load('image-1')
    await wait(0)
    expect(mockDownloads).toEqual([])
    mockFiles.delete(A)

    await answer(0, 'image-1')

    expect(await ended).toBe('posted')
    expect(await shown(loading)).toBe('downloaded image-1')
    expect(mockDownloads).toHaveLength(1)
  })

  test("waits for no upload when it is someone else's, or when none runs to its channel", async () => {
    await send(A, 'channel-2')
    expect(await shown(load('image-own'))).toBe('downloaded image-own')

    await send(B)
    expect(await shown(load('image-theirs', false))).toBe('downloaded image-theirs')
  })

  test.each([
    ['with its message waiting', true],
    ['before its message came', false],
  ])('is not kept when the session ended before the answer, %s', async (_when, waiting) => {
    await send(A)
    const loading = waiting ? load('image-1').catch(() => 'not kept') : 'not kept'
    await changePerson()

    await answer(0, 'image-1')
    await wait(0)

    expect(await loading).toBe('not kept')
    expect(mockDownloads).toEqual([])
    expect([...mockFiles.keys()]).toEqual([A, B])
  })

  test('is not downloaded for the next person when the upload fails after the session ended', async () => {
    await send(A)
    const loading = load('image-1').catch(() => 'not kept')
    await changePerson()

    await act(async () => uploads[0]?.lose())

    expect(await loading).toBe('not kept')
    expect(mockDownloads).toEqual([])
  })

  test("is downloaded for the next person, not copied from the last one's upload", async () => {
    await send(A)
    await changePerson()
    const loading = load('image-1')
    await wait(0)

    await answer(0, 'image-1')

    expect(await shown(loading)).toBe('downloaded image-1')
  })

  test("is downloaded for the next person at once, while the last one's upload still runs", async () => {
    await send(A)
    const last = load('image-1').catch(() => 'not kept')
    await changePerson()
    await wait(0)

    const next = load('image-1')
    await wait(0)

    expect(mockDownloads).toHaveLength(1)
    expect(await last).toBe('not kept')
    expect(await shown(next)).toBe('downloaded image-1')
  })

  test('is still its own when the same session is saved again before the answer', async () => {
    await send(A)
    await send(B)
    const waiting = load('image-1')
    await saveSession('test-session')
    const later = load('image-2')

    await answer(0, 'image-1')
    await answer(1, 'image-2')

    expect(await shown(waiting)).toBe('photo A')
    expect(await shown(later)).toBe('photo B')
  })
})
