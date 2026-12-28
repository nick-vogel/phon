import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { withoutMetadata } from '../../src/image-metadata.ts'

/** What every metadata part here holds, so one search finds any that is left. */
const SECRET = 'GPS-SECRET'

type Part = number[] | string

/** The bytes of parts in order, a string as its Latin-1 characters. */
function bytesOf(...parts: Part[]): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(
    parts.flatMap((part) =>
      typeof part === 'string' ? [...part].map((character) => character.charCodeAt(0)) : part,
    ),
  )
}

const big16 = (value: number) => [value >> 8, value & 0xff]
const big32 = (value: number) => [...big16(value >>> 16), ...big16(value & 0xffff)]
const little32 = (value: number) => big32(value).reverse()

/** Exif data in either byte order, with a secret text and, when given, an orientation. */
function tiff(order: 'II' | 'MM', orientation?: number): number[] {
  const flip = (bytes: number[]) => (order === 'MM' ? bytes : [...bytes].reverse())
  const entries = [
    [...flip(big16(0x010e)), ...flip(big16(2)), ...flip(big32(SECRET.length)), ...flip(big32(100))],
    ...(orientation === undefined
      ? []
      : [
          [
            ...[flip(big16(0x0112)), flip(big16(3)), flip(big32(1))].flat(),
            ...flip(big16(orientation)),
            ...[0, 0],
          ],
        ]),
  ]
  return [
    ...bytesOf(order, flip(big16(42)), flip(big32(8)), flip(big16(entries.length))),
    ...entries.flat(),
    ...bytesOf([0, 0, 0, 0], SECRET),
  ]
}

const segment = (marker: number, ...payload: Part[]): number[] => {
  const data = bytesOf(...payload)
  return [0xff, marker, ...big16(data.length + 2), ...data]
}

const chunk = (type: string, ...data: Part[]): number[] => {
  const bytes = bytesOf(...data)
  return [...big32(bytes.length), ...bytesOf(type), ...bytes, 1, 2, 3, 4]
}

const riff = (type: string, ...data: Part[]): number[] => {
  const bytes = bytesOf(...data)
  return [...bytesOf(type), ...little32(bytes.length), ...bytes, ...(bytes.length % 2 ? [0] : [])]
}

const webp = (...chunks: number[][]) => {
  const body = bytesOf('WEBP', ...chunks)
  return bytesOf('RIFF', little32(body.length), [...body])
}

const subBlocks = (...blocks: Part[]): number[] => [
  ...blocks.flatMap((block) => {
    const bytes = bytesOf(block)
    return [bytes.length, ...bytes]
  }),
  0,
]

/** The one orientation that may be left, as this server writes it. */
const orientationOnly = (orientation: number) => [
  ...bytesOf('MM', [0, 42], big32(8), big16(1), big16(0x0112), big16(3), big32(1)),
  ...[0, orientation, 0, 0, 0, 0, 0, 0],
]

/** The CRC-32 of an `eXIf` chunk that holds orientation 8, from Python's `zlib.crc32`. */
const EXIF_8_CRC = 0x86583034

const SOI = [0xff, 0xd8]
const EOI = [0xff, 0xd9]
const table = segment(0xdb, [0, 1, 2, 3])
const frame = segment(0xc2, [8, 0, 1, 0, 1, 1])
/** A scan whose data holds a stuffed 0xFF and a restart marker, which do not end it. */
const scan = [...segment(0xda, [1, 1, 0]), 7, 0xff, 0x00, 8, 0xff, 0xd3, 9]
const jfif = segment(0xe0, 'JFIF\0', [1, 1, 0, 0, 72, 0, 72, 0, 0])

describe('a JPEG without its metadata', () => {
  it('keeps the picture, its colours and its JFIF header, and loses everything else', () => {
    const icc = segment(0xe2, 'ICC_PROFILE\0', [1, 1, 5, 5])
    const adobe = segment(0xee, 'Adobe', [0, 100, 0, 0, 0, 0, 1])
    const photo = bytesOf(
      SOI,
      jfif,
      segment(0xe1, 'Exif\0\0', tiff('MM', 1)),
      segment(0xe1, 'http://ns.adobe.com/xap/1.0/\0', SECRET),
      icc,
      segment(0xe2, 'MPF\0', SECRET),
      segment(0xed, 'Photoshop 3.0\0', SECRET),
      adobe,
      segment(0xe5, SECRET),
      segment(0xfe, SECRET),
      table,
      frame,
      scan,
      segment(0xfe, SECRET),
      scan,
      EOI,
      // A phone's second picture or video, after the end of the first.
      SOI,
      segment(0xe1, 'Exif\0\0', tiff('II')),
      EOI,
      SECRET,
    )

    assert.deepEqual(
      withoutMetadata(photo, 'image/jpeg'),
      bytesOf(SOI, jfif, icc, adobe, table, frame, scan, scan, EOI),
    )
  })

  it('keeps a turned photo turned, from Exif data in either byte order, and nothing else of it', () => {
    for (const order of ['II', 'MM'] as const) {
      const photo = bytesOf(SOI, segment(0xe1, 'Exif\0\0', tiff(order, 6)), table, scan, EOI)

      assert.deepEqual(
        withoutMetadata(photo, 'image/jpeg'),
        bytesOf(SOI, segment(0xe1, 'Exif\0\0', orientationOnly(6)), table, scan, EOI),
      )
    }
  })

  it('takes the thumbnail out of the JFIF header', () => {
    const header = segment(0xe0, 'JFIF\0', [1, 1, 0, 0, 72, 0, 72, 1, 1], [9, 9, 9])

    assert.deepEqual(
      withoutMetadata(bytesOf(SOI, header, table, scan, EOI), 'image/jpeg'),
      bytesOf(SOI, jfif, table, scan, EOI),
    )
  })

  it('finds the metadata after stray and fill bytes, as a decoder does', () => {
    const photo = bytesOf(
      SOI,
      [1, 2, 0xff, 0xff],
      segment(0xe1, 'Exif\0\0', tiff('MM')),
      [3],
      table,
      scan,
      [0xff, 0xff],
      segment(0xfe, SECRET),
      EOI,
    )

    assert.deepEqual(withoutMetadata(photo, 'image/jpeg'), bytesOf(SOI, table, scan, EOI))
  })
})

describe('a PNG without its metadata', () => {
  const signature = [0x89, ...bytesOf('PNG\r\n'), 0x1a, 0x0a]

  it('keeps the picture, its colours and its animation, and loses everything else', () => {
    const header = chunk('IHDR', big32(1), big32(1), [8, 3, 0, 0, 0])
    const kept = [
      header,
      chunk('iCCP', 'P3\0\0', [1]),
      chunk('acTL', big32(1), big32(0)),
      chunk('PLTE', [1, 2, 3]),
      chunk('tRNS', [0]),
      chunk('fcTL', [4]),
      chunk('IDAT', [5, 6]),
      chunk('fdAT', [7]),
    ]
    const end = chunk('IEND')
    const picture = bytesOf(
      signature,
      header,
      chunk('eXIf', tiff('MM', 1)),
      chunk('tEXt', 'Comment\0', SECRET),
      chunk('zTXt', SECRET),
      chunk('iTXt', 'XML:com.adobe.xmp\0', SECRET),
      chunk('tIME', [7, 230, 1, 1, 1, 1, 1]),
      chunk('caBX', SECRET),
      ...kept.slice(1),
      end,
      SECRET,
    )

    assert.deepEqual(withoutMetadata(picture, 'image/png'), bytesOf(signature, ...kept, end))
  })

  it('keeps a turned picture turned, in a chunk with a correct checksum', () => {
    const header = chunk('IHDR', big32(1))
    const stripped = withoutMetadata(
      bytesOf(signature, header, chunk('eXIf', tiff('II', 8)), chunk('IEND')),
      'image/png',
    )

    assert.deepEqual(
      stripped,
      bytesOf(
        signature,
        header,
        [...big32(26), ...bytesOf('eXIf'), ...orientationOnly(8), ...big32(EXIF_8_CRC)],
        chunk('IEND'),
      ),
    )
  })
})

describe('a WebP without its metadata', () => {
  const lossy = riff('VP8 ', [1, 2, 3])
  const canvas = [0, 0, 0, 9, 0, 0, 9, 0, 0]

  it('keeps the picture, clears the marks of what is gone, and loses everything else', () => {
    const colours = riff('ICCP', [4, 4])
    const picture = webp(
      riff('VP8X', [0x20 | 0x08 | 0x04], canvas),
      colours,
      lossy,
      riff('EXIF', tiff('II', 1)),
      riff('XMP ', SECRET),
      riff('NOTE', SECRET),
    )

    assert.deepEqual(
      withoutMetadata(bytesOf([...picture], SECRET), 'image/webp'),
      webp(riff('VP8X', [0x20], canvas), colours, lossy),
    )
  })

  it('keeps a turned picture turned, with or without the header some programs add', () => {
    for (const header of ['', 'Exif\0\0']) {
      const picture = webp(riff('VP8X', [0x08], canvas), lossy, riff('EXIF', header, tiff('MM', 3)))

      assert.deepEqual(
        withoutMetadata(picture, 'image/webp'),
        webp(riff('VP8X', [0x08], canvas), lossy, riff('EXIF', orientationOnly(3))),
      )
    }
  })

  it('keeps an animation, without what is hidden in one of its frames', () => {
    const place = Array.from({ length: 16 }, (_, index) => index)
    const start = [riff('VP8X', [0x02], canvas), riff('ANIM', [0, 0, 0, 0, 0, 0])]

    assert.deepEqual(
      withoutMetadata(
        webp(...start, riff('ANMF', place, riff('ALPH', [1]), lossy, riff('NOTE', SECRET))),
        'image/webp',
      ),
      webp(...start, riff('ANMF', place, riff('ALPH', [1]), lossy)),
    )
  })
})

describe('a GIF without its metadata', () => {
  it('keeps the frames, their colours and the repeat count, and loses everything else', () => {
    const header = bytesOf('GIF89a', [1, 0, 1, 0, 0x80, 0, 0], [1, 1, 1, 2, 2, 2])
    const loop = [0x21, 0xff, 11, ...bytesOf('NETSCAPE2.0'), ...subBlocks([1, 0, 0])]
    const control = [0x21, 0xf9, ...subBlocks([0, 5, 0, 0])]
    const image = [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0x80, 3, 3, 3, 4, 4, 4, 2, ...subBlocks([0x4c, 1])]
    const animation = bytesOf(
      [...header],
      loop,
      [0x21, 0xff, 11, ...bytesOf('XMP DataXMP'), ...subBlocks(SECRET)],
      [0x21, 0xfe, ...subBlocks(SECRET, SECRET)],
      control,
      image,
      control,
      image,
      [0x3b],
      SECRET,
    )

    assert.deepEqual(
      withoutMetadata(animation, 'image/gif'),
      bytesOf([...header], loop, control, image, control, image, [0x3b]),
    )
  })
})

describe('a file of a type with no reader', () => {
  it('comes back as it is, also when its type is a name every object holds', () => {
    const file = bytesOf('not a picture')
    for (const type of ['image/heic', 'constructor', '__proto__', 'toString']) {
      assert.deepEqual(withoutMetadata(file, type), file, type)
    }
  })
})

describe('a file cut short', () => {
  it('comes back without its metadata, and never fails', () => {
    const photo = bytesOf(SOI, segment(0xe1, 'Exif\0\0', tiff('MM', 6), SECRET), table, scan, EOI)
    const files: Array<[string, Uint8Array<ArrayBuffer>]> = [
      ['image/jpeg', photo],
      ['image/png', bytesOf([0x89], 'PNG\r\n', [0x1a, 0x0a], chunk('eXIf', tiff('II', 6)))],
      ['image/webp', webp(riff('VP8X', [0x08, 0, 0, 0]), riff('EXIF', tiff('II', 6)))],
      ['image/gif', bytesOf('GIF89a', [1, 0, 1, 0, 0, 0, 0, 0x21, 0xfe], subBlocks(SECRET))],
    ]
    for (const [type, whole] of files) {
      for (let length = 3; length <= whole.length; length += 1) {
        const left = withoutMetadata(whole.slice(0, length), type)
        assert.ok(!String.fromCharCode(...left).includes(SECRET), `${type} cut at ${length}`)
      }
    }
  })
})
