import type { Gif } from '@phon/api-types'
import { clearSession, saveSession } from '../../src/api/session'
import { signIn } from './signed-in'
import { startApp } from './start-app'
import { findSignInButton } from './steps'

// The photos and GIFs the app downloaded, on a fake file system: a map of paths, where a folder
// exists while something is in it. What these tests cannot observe: the phone's own delete.

const mockFiles = new Set<string>()
let mockDownload: (path: string) => Promise<void> = async () => {}
let mockExistsError: Error | null = null

jest.mock('expo-file-system', () => {
  class Directory {
    readonly path: string
    constructor(parent: string, name: string) {
      this.path = `${parent}/${name}`
    }
    get exists() {
      return [...mockFiles].some((path) => path.startsWith(`${this.path}/`))
    }
    create() {}
    delete() {
      for (const path of mockFiles) if (path.startsWith(`${this.path}/`)) mockFiles.delete(path)
    }
  }
  class File {
    readonly uri: string
    constructor(directory: Directory, name: string) {
      this.uri = `${directory.path}/${name}`
    }
    get exists() {
      if (mockExistsError !== null) throw mockExistsError
      return mockFiles.has(this.uri)
    }
    static async downloadFileAsync(_url: string, destination: File) {
      await mockDownload(destination.uri)
      mockFiles.add(destination.uri)
      return destination
    }
    async move(to: File) {
      mockFiles.delete(this.uri)
      mockFiles.add(to.uri)
    }
    delete() {
      mockFiles.delete(this.uri)
    }
  }
  return { Directory, File, Paths: { cache: 'cache' } }
})

const { keptImage, localGif, localImage } =
  jest.requireActual<typeof import('../../src/api/images')>('../../src/api/images')

const PHOTO = { id: 'image-1', contentType: 'image/jpeg' }
const GIF = { id: 'gif-1', send: { url: 'https://gifs.example/1.gif' } } as Gif

afterEach(() => {
  mockFiles.clear()
  mockDownload = async () => {}
  mockExistsError = null
})

test('the photos and GIFs of a session leave the phone when it ends, and nothing else does', async () => {
  await signIn()
  await startApp({ initialUrl: '/' })
  await localImage('channel-1', PHOTO)
  await localGif(GIF)
  mockFiles.add('cache/other/kept')
  expect([...mockFiles].sort()).toEqual([
    'cache/gifs/gif-1.gif',
    'cache/images/image-1.jpg',
    'cache/other/kept',
  ])

  await clearSession()
  await findSignInButton()

  expect([...mockFiles]).toEqual(['cache/other/kept'])
})

test('a downloaded photo is found at once by keptImage, and gone once the session ends', async () => {
  await signIn()
  await startApp({ initialUrl: '/' })
  expect(keptImage(PHOTO)).toBeNull()

  const uri = await localImage('channel-1', PHOTO)
  expect(keptImage(PHOTO)).toBe(uri)

  await clearSession()
  await findSignInButton()
  expect(keptImage(PHOTO)).toBeNull()
})

test('when checking the cache throws, keptImage falls back to localImage and its failure still surfaces', async () => {
  await signIn()
  const unreadable = new Error('cache unreadable')
  mockExistsError = unreadable

  expect(keptImage(PHOTO)).toBeNull()
  await expect(localImage('channel-1', PHOTO)).rejects.toBe(unreadable)
})

test('photos an earlier version left behind go at a signed-out start', async () => {
  mockFiles.add('cache/images/left.jpg')

  await startApp()
  await findSignInButton()

  expect([...mockFiles]).toEqual([])
})

test.each([
  ['photo', () => localImage('channel-1', PHOTO)],
  ['GIF', () => localGif(GIF)],
])(
  'a %s that arrives after its session ended is not kept, for the next person either',
  async (_what, load) => {
    let arrives = () => {}
    mockDownload = () =>
      new Promise((resolve) => {
        arrives = resolve
      })
    await saveSession('test-session')
    const loading = load()
    await clearSession()
    await saveSession('next-session')

    arrives()

    await expect(loading).rejects.toThrow()
    expect([...mockFiles]).toEqual([])
  },
)
