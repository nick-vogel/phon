import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as ImagePicker from 'expo-image-picker'
import sharp from 'sharp'
import { imagePickers } from '../../src/image-picker'

// What the gallery hands the chat library for a picked photo. The native image modules answer with
// sharp here, which encodes WebP with libwebp, as both phones do, so each test reads the pixels of
// a real file. What this cannot observe is the phones' own encoders, or that they write no metadata.

/** A photo the fake image manipulator has rendered: its pixels, and where it saves its files. */
interface MockRendered {
  png: Buffer
  directory: string
}

jest.mock('expo-image-picker', () => ({
  UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' },
  launchImageLibraryAsync: jest.fn(),
}))

jest.mock('expo-image-manipulator', () => {
  const { randomUUID } = jest.requireActual<typeof import('node:crypto')>('node:crypto')
  const load = jest.requireActual<typeof import('sharp').default>('sharp')

  // A phone renders every photo with an alpha channel, an opaque one too.
  async function rendered(source: string | MockRendered, size?: { width: number; height: number }) {
    const image = load(typeof source === 'string' ? source.replace('file://', '') : source.png)
    if (size !== undefined) image.resize({ ...size, fit: 'fill' })
    const { data, info } = await image.ensureAlpha().png().toBuffer({ resolveWithObject: true })
    const directory =
      typeof source === 'string'
        ? source.replace('file://', '').replace(/\/[^/]*$/, '')
        : source.directory
    return {
      png: data,
      directory,
      width: info.width,
      height: info.height,
      async saveAsync({ format, compress }: { format: 'jpeg' | 'webp'; compress: number }) {
        const path = `${directory}/${randomUUID()}.${format}`
        // iOS writes a colour profile into every WebP, so an opaque one has a VP8X chunk too.
        await load(data)
          .withIccProfile('srgb')
          .toFormat(format, { quality: compress * 100 })
          .toFile(path)
        return { uri: `file://${path}`, width: info.width, height: info.height }
      },
    }
  }

  return {
    SaveFormat: { JPEG: 'jpeg', PNG: 'png', WEBP: 'webp' },
    ImageManipulator: {
      manipulate(source: string | MockRendered) {
        let size: { width: number; height: number } | undefined
        const context = {
          resize(to: { width: number; height: number }) {
            size = to
            return context
          },
          renderAsync: () => rendered(source, size),
        }
        return context
      },
    },
  }
})

jest.mock('expo-file-system', () => {
  const fs = jest.requireActual<typeof import('node:fs')>('node:fs')
  class File {
    readonly uri: string
    constructor(uri: string) {
      this.uri = uri
    }
    open() {
      const descriptor = fs.openSync(this.uri.replace('file://', ''), 'r')
      return {
        async readBytes(length: number) {
          const bytes = new Uint8Array(length)
          return bytes.subarray(0, fs.readSync(descriptor, bytes, 0, length, null))
        },
        close: () => fs.closeSync(descriptor),
      }
    }
  }
  return { File, FileMode: { ReadOnly: 'r' } }
})

let directory: string

beforeAll(() => {
  directory = mkdtempSync(join(tmpdir(), 'phon-photo-upload-'))
})

afterAll(() => {
  rmSync(directory, { recursive: true, force: true })
})

/** A dark square in the middle of a picture whose other pixels all have this opacity. */
async function png(name: string, width: number, height: number, alpha: number): Promise<string> {
  const mark = await sharp({
    create: { width: width / 2, height: height / 2, channels: 4, background: '#204060' },
  })
    .png()
    .toBuffer()
  const path = join(directory, name)
  await sharp({
    create: { width, height, channels: 4, background: { r: 200, g: 180, b: 40, alpha } },
  })
    .composite([{ input: mark }])
    .png()
    .toFile(path)
  return path
}

/** What the gallery answers when this file is picked, and the file it would upload. */
async function pick(path: string, name: string) {
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
    canceled: false,
    assets: [{ uri: `file://${path}`, width: 0, height: 0, mimeType: 'image/png', fileName: name }],
  })
  const [attachment] = (await imagePickers.gallery?.()) ?? []
  if (attachment?.type !== 'image') throw new Error('no image was picked')
  const file = sharp(attachment.uri.replace('file://', ''))
  return { attachment, file, metadata: await file.metadata() }
}

test('a PNG with a transparent background keeps it, scaled down to the upload size', async () => {
  const path = await png('logo.png', 3000, 1500, 0)

  const { attachment, file, metadata } = await pick(path, 'logo.png')

  expect(metadata).toMatchObject({ width: 2048, height: 1024, hasAlpha: true })
  const { data, info } = await file.raw().toBuffer({ resolveWithObject: true })
  const alphaAt = (x: number, y: number) => data[(y * info.width + x) * info.channels + 3]
  expect(alphaAt(0, 0)).toBe(0)
  expect(alphaAt(1024, 512)).toBe(255)
  expect(attachment).toMatchObject({
    width: 2048,
    height: 1024,
    mimeType: `image/${metadata.format}`,
    fileName: `logo.${metadata.format}`,
  })
})

test('a PNG with no transparent pixel, as a screenshot is, still uploads as a JPEG', async () => {
  const path = await png('screenshot.png', 1206, 2622, 1)
  expect((await sharp(path).metadata()).hasAlpha).toBe(true)

  const { attachment, metadata } = await pick(path, 'screenshot.png')

  expect(metadata).toMatchObject({ format: 'jpeg', width: 942, height: 2048 })
  expect(attachment).toMatchObject({
    width: 942,
    height: 2048,
    mimeType: 'image/jpeg',
    fileName: 'screenshot.jpg',
  })
})
