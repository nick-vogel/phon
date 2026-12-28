/**
 * Takes the metadata out of a posted image: where and when it was taken, with which phone, by whom,
 * and any text a program left in it. The picture itself is copied byte for byte, never drawn again.
 *
 * Each format's reader keeps only the parts it knows a picture needs to look the same, so a part it
 * does not know is left out, and so is anything after the picture's end, where phones put a second
 * picture or a video. Of the Exif data only the orientation stays, since a phone photo is often
 * stored on its side.
 */

/** An image's bytes without its metadata. A type with no reader here comes back as it is. */
export function withoutMetadata(
  bytes: Uint8Array<ArrayBuffer>,
  contentType: string,
): Uint8Array<ArrayBuffer> {
  const read = READERS.get(contentType)
  if (read === undefined) return bytes
  return joined(read(bytes))
}

/** A map, since an object would also find a type such as `constructor`, which an uploader can send. */
const READERS = new Map<string, (bytes: Uint8Array) => Uint8Array[]>([
  ['image/jpeg', jpegParts],
  ['image/png', pngParts],
  ['image/webp', webpParts],
  ['image/gif', gifParts],
])

/**
 * A JPEG is a run of segments: 0xFF, a marker, and for most a length and a payload. A start of scan
 * (SOS) is followed by the picture's own data, up to the next marker that is not a restart.
 */
function jpegParts(bytes: Uint8Array): Uint8Array[] {
  const parts = [bytes.subarray(0, 2)]
  let oriented = false
  let at = 2
  while (at < bytes.length) {
    // Any byte before the next marker is not the picture's: a decoder skips it too.
    at = bytes.indexOf(0xff, at)
    if (at === -1) break
    while (bytes[at] === 0xff) at += 1
    const marker = bytes[at]
    at += 1
    if (marker === undefined) break
    if (marker === JPEG.end) {
      parts.push(Uint8Array.of(0xff, marker))
      break
    }
    // Markers with no length, and 0xFF 0x00, which is no marker.
    if (marker <= 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue
    const length = uint16(bytes, at)
    if (length === null || length < 2) break
    const payload = bytes.subarray(at + 2, at + length)
    at += length
    if (marker === JPEG.app1) {
      const orientation = startsWith(payload, EXIF) ? orientationOf(payload.subarray(6)) : null
      if (orientation !== null && !oriented) {
        parts.push(jpegSegment(marker, joined([EXIF, orientationTiff(orientation)])))
        oriented = true
      }
      continue
    }
    if (marker === JPEG.app0) {
      // The JFIF header without its thumbnail, whose two sizes are its last bytes.
      if (startsWith(payload, JFIF) && payload.length >= 14) {
        parts.push(jpegSegment(marker, joined([payload.subarray(0, 12), Uint8Array.of(0, 0)])))
      }
      continue
    }
    const kept =
      isJpegPicture(marker) ||
      (marker === JPEG.app2 && startsWith(payload, ICC_PROFILE)) ||
      (marker === JPEG.app14 && startsWith(payload, ADOBE))
    if (!kept) continue
    parts.push(Uint8Array.of(0xff, marker, length >> 8, length & 0xff), payload)
    if (marker === JPEG.scan) {
      const end = jpegScanEnd(bytes, at)
      parts.push(bytes.subarray(at, end))
      at = end
    }
  }
  return parts
}

const JPEG = {
  end: 0xd9,
  scan: 0xda,
  app0: 0xe0,
  app1: 0xe1,
  app2: 0xe2,
  app14: 0xee,
} as const

/** Frame headers, tables, scans and restart intervals: what a decoder draws the picture from. */
function isJpegPicture(marker: number): boolean {
  return (marker >= 0xc0 && marker <= 0xcf) || (marker >= JPEG.scan && marker <= 0xdf)
}

/** Where a scan's data ends: at the next marker but a restart. 0xFF 0x00 is a data byte. */
function jpegScanEnd(bytes: Uint8Array, start: number): number {
  let at = start
  while (true) {
    at = bytes.indexOf(0xff, at)
    if (at === -1) return bytes.length
    let next = at + 1
    while (bytes[next] === 0xff) next += 1
    const marker = bytes[next]
    if (marker === undefined) return at
    if (marker !== 0x00 && !(marker >= 0xd0 && marker <= 0xd7)) return at
    at = next + 1
  }
}

function jpegSegment(marker: number, payload: Uint8Array): Uint8Array {
  const length = payload.length + 2
  return joined([Uint8Array.of(0xff, marker, length >> 8, length & 0xff), payload])
}

/**
 * The PNG chunks that make the picture: its header, palette, data and end, its transparency, its
 * colours and pixel shape, and an animation's frames.
 */
const PNG_PICTURE = new Set([
  ...['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'bKGD', 'pHYs', 'sBIT'],
  ...['gAMA', 'cHRM', 'sRGB', 'iCCP', 'cICP', 'mDCV', 'cLLI'],
  ...['acTL', 'fcTL', 'fdAT'],
])

/** A PNG is its signature, then chunks: a length, a type, the data, and a CRC of the last two. */
function pngParts(bytes: Uint8Array): Uint8Array[] {
  const parts = [bytes.subarray(0, 8)]
  let at = 8
  while (at + 8 <= bytes.length) {
    const length = uint32(bytes, at)
    const type = text(bytes, at + 4, 4)
    const end = at + 12 + length
    if (PNG_PICTURE.has(type)) parts.push(bytes.subarray(at, end))
    if (type === 'eXIf') {
      const orientation = orientationOf(bytes.subarray(at + 8, at + 8 + length))
      if (orientation !== null) parts.push(pngChunk(type, orientationTiff(orientation)))
    }
    if (type === 'IEND') break
    at = end
  }
  return parts
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const checked = joined([ascii(type), data])
  return joined([bigEndian32(data.length), checked, bigEndian32(crc32(checked))])
}

/** The CRC-32 of a PNG chunk's type and data. */
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return ~crc >>> 0
}

/** The WebP chunks that make the picture, an animation's and one frame's alike. */
const WEBP_PICTURE = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF', 'ICCP'])

/** In a WebP's `VP8X` flags: it holds Exif data, and it holds XMP data. */
const WEBP_EXIF = 0x08
const WEBP_XMP = 0x04

/** A WebP is `RIFF`, the size of the rest, `WEBP`, then its chunks. */
function webpParts(bytes: Uint8Array): Uint8Array[] {
  const size = littleEndian32(bytes, 4)
  const chunks = webpChunks(bytes.subarray(12, 8 + size))
  // `VP8X` comes first when there is one, and says which of the others there are.
  const extended = chunks[0]?.type === 'VP8X' ? chunks[0] : null
  let orientation: number | null = null
  const kept: Uint8Array[] = []
  for (const { type, data } of chunks) {
    if (type === 'EXIF' && extended !== null && orientation === null) {
      // Some programs write the JPEG's `Exif` header here too.
      orientation = orientationOf(startsWith(data, EXIF) ? data.subarray(6) : data)
      if (orientation !== null) kept.push(webpChunk(type, orientationTiff(orientation)))
    } else if (type === 'ANMF') {
      // A frame is 16 bytes of its place and time, then chunks of its own.
      const frame = webpChunks(data.subarray(16)).filter((chunk) => WEBP_PICTURE.has(chunk.type))
      const picture = frame.map((chunk) => webpChunk(chunk.type, chunk.data))
      kept.push(webpChunk(type, joined([data.subarray(0, 16), ...picture])))
    } else if (type !== 'VP8X' && WEBP_PICTURE.has(type)) kept.push(webpChunk(type, data))
  }
  if (extended !== null) {
    const flags = extended.data.slice()
    flags[0] = ((flags[0] ?? 0) & ~(WEBP_EXIF | WEBP_XMP)) | (orientation === null ? 0 : WEBP_EXIF)
    kept.unshift(webpChunk('VP8X', flags))
  }
  const rest = joined([ascii('WEBP'), ...kept])
  return [ascii('RIFF'), fromLittleEndian32(rest.length), rest]
}

/** A run of WebP chunks: a type, a length, the data, and a zero byte after an odd length. */
function webpChunks(bytes: Uint8Array): Array<{ type: string; data: Uint8Array }> {
  const chunks: Array<{ type: string; data: Uint8Array }> = []
  let at = 0
  while (at + 8 <= bytes.length) {
    const length = littleEndian32(bytes, at + 4)
    chunks.push({ type: text(bytes, at, 4), data: bytes.subarray(at + 8, at + 8 + length) })
    at += 8 + length + (length % 2)
  }
  return chunks
}

function webpChunk(type: string, data: Uint8Array): Uint8Array {
  return joined([
    ascii(type),
    fromLittleEndian32(data.length),
    data,
    new Uint8Array(data.length % 2),
  ])
}

/** The GIF application extensions that say how often an animation repeats. */
const GIF_LOOPS = ['NETSCAPE2.0', 'ANIMEXTS1.0']

/**
 * A GIF is a header, its colours, then blocks: an image, or an extension of one kind. A comment and
 * any application's own data but the repeat count are left out.
 */
function gifParts(bytes: Uint8Array): Uint8Array[] {
  const headerEnd = 13 + gifColours(bytes[10])
  const parts = [bytes.subarray(0, headerEnd)]
  let at = headerEnd
  while (at < bytes.length) {
    const start = at
    if (bytes[at] === GIF.image) {
      // The descriptor, the image's own colours, one byte of code size, then its data.
      at = gifSubBlocksEnd(bytes, at + 11 + gifColours(bytes[at + 9]))
      parts.push(bytes.subarray(start, at))
    } else if (bytes[at] === GIF.extension) {
      const label = bytes[at + 1]
      at = gifSubBlocksEnd(bytes, at + 2)
      const kept =
        label === GIF.control ||
        label === GIF.plainText ||
        (label === GIF.application && GIF_LOOPS.includes(text(bytes, start + 3, 11)))
      if (kept) parts.push(bytes.subarray(start, at))
    } else {
      // The trailer ends the file, and so does anything that is no block.
      parts.push(Uint8Array.of(GIF.trailer))
      break
    }
  }
  return parts
}

const GIF = {
  extension: 0x21,
  image: 0x2c,
  trailer: 0x3b,
  plainText: 0x01,
  control: 0xf9,
  application: 0xff,
} as const

/** How many bytes a GIF's colour table takes, from the flags that say whether it has one. */
function gifColours(flags = 0): number {
  return flags & 0x80 ? 3 * 2 ** ((flags & 0x07) + 1) : 0
}

/** Where a GIF's run of data blocks ends: each starts with its length, and a zero ends the run. */
function gifSubBlocksEnd(bytes: Uint8Array, start: number): number {
  let at = start
  while (at < bytes.length) {
    const length = bytes[at] as number
    at += 1 + length
    if (length === 0) break
  }
  return at
}

const EXIF = ascii('Exif\0\0')
const JFIF = ascii('JFIF\0')
const ICC_PROFILE = ascii('ICC_PROFILE\0')
const ADOBE = ascii('Adobe')

/** The tag of an Exif orientation. */
const ORIENTATION = 0x0112

/**
 * The orientation Exif data gives a picture that is stored turned or mirrored (2 to 8), or null for
 * one that is upright, has none, or whose data cannot be read. Exif data is a TIFF file: its byte
 * order, then the place of a list of 12-byte entries.
 */
function orientationOf(tiff: Uint8Array): number | null {
  const order = text(tiff, 0, 2)
  if (tiff.length < 8 || (order !== 'II' && order !== 'MM')) return null
  const little = order === 'II'
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength)
  const list = view.getUint32(4, little)
  if (list + 2 > tiff.length) return null
  const entries = view.getUint16(list, little)
  for (let index = 0; index < entries; index += 1) {
    const entry = list + 2 + index * 12
    if (entry + 12 > tiff.length) return null
    if (view.getUint16(entry, little) !== ORIENTATION) continue
    const value = view.getUint16(entry + 8, little)
    return value >= 2 && value <= 8 ? value : null
  }
  return null
}

/** Exif data that holds an orientation and nothing else. */
function orientationTiff(orientation: number): Uint8Array {
  return Uint8Array.of(
    ...[0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8],
    ...[0, 1, ORIENTATION >> 8, ORIENTATION & 0xff, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0],
    ...[0, 0, 0, 0],
  )
}

function joined(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const all = new Uint8Array(parts.reduce((length, part) => length + part.length, 0))
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }
  return all
}

function startsWith(bytes: Uint8Array, prefix: Uint8Array): boolean {
  return prefix.length <= bytes.length && prefix.every((byte, index) => bytes[index] === byte)
}

function ascii(characters: string): Uint8Array {
  return Uint8Array.from(characters, (character) => character.charCodeAt(0))
}

function text(bytes: Uint8Array, at: number, length: number): string {
  return String.fromCharCode(...bytes.subarray(at, at + length))
}

function uint16(bytes: Uint8Array, at: number): number | null {
  const [high, low] = bytes.subarray(at, at + 2)
  return high === undefined || low === undefined ? null : high * 256 + low
}

function uint32(bytes: Uint8Array, at: number): number {
  return bytes.subarray(at, at + 4).reduce((value, byte) => value * 256 + byte, 0)
}

function littleEndian32(bytes: Uint8Array, at: number): number {
  return bytes.subarray(at, at + 4).reduceRight((value, byte) => value * 256 + byte, 0)
}

function bigEndian32(value: number): Uint8Array {
  return Uint8Array.of(value >>> 24, value >>> 16, value >>> 8, value)
}

function fromLittleEndian32(value: number): Uint8Array {
  return bigEndian32(value).reverse()
}
