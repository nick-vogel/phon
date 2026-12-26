/**
 * The size rule for a picked photo before it uploads: the long side at most 2048 pixels, so a photo
 * in a channel is quick to send and quick to load. Pure, so a test runs it without a phone.
 */

/** The longest side, in pixels, a photo uploads at. */
export const LONG_SIDE = 2048

/**
 * Whether a picked image uploads exactly as picked: a GIF or WebP, which may be animated and would
 * lose its animation if redrawn. Typed by the picker's MIME type, else by the uri's extension.
 */
export function keepsAsPicked(image: { mimeType?: string; uri: string }): boolean {
  if (image.mimeType !== undefined) return ANIMATED_TYPES.has(image.mimeType)
  return /\.(gif|webp)$/i.test(image.uri)
}

const ANIMATED_TYPES = new Set(['image/gif', 'image/webp'])

/**
 * Whether a picked image may have a transparent background to keep: a PNG, typed as `keepsAsPicked`
 * types one. Being a PNG is not enough, since an iPhone's screenshots are PNGs with no transparent
 * pixel, so `hasTransparency` answers for the image itself.
 */
export function mayBeTransparent(image: { mimeType?: string; uri: string }): boolean {
  if (image.mimeType !== undefined) return image.mimeType === 'image/png'
  return /\.png$/i.test(image.uri)
}

/** How many of a WebP file's first bytes `hasTransparency` reads. */
export const WEBP_HEADER_BYTES = 21

/**
 * Whether a lossy WebP file, by its first `WEBP_HEADER_BYTES`, holds a pixel that is not fully
 * opaque. The first byte in its `VP8X` chunk, byte 20, has an alpha flag, 0x10, which libwebp, the
 * encoder of both phones, sets from the pixels: an image with an alpha channel and no transparent
 * pixel is written without it. The chunk alone says nothing, since iOS writes one for the colour
 * profile it puts in every file.
 */
export function hasTransparency(webp: Uint8Array): boolean {
  const chunk = String.fromCharCode(...webp.subarray(12, 16))
  return chunk === 'VP8X' && ((webp[20] ?? 0) & 0x10) !== 0
}

/**
 * The size a photo uploads at: its long side scaled to at most `LONG_SIDE`, the ratio kept. A photo
 * already at or below `LONG_SIDE` keeps its size; it is never scaled up.
 */
export function uploadSize(width: number, height: number): { width: number; height: number } {
  const scale = LONG_SIDE / Math.max(width, height)
  if (scale >= 1) return { width, height }
  return { width: Math.round(width * scale), height: Math.round(height * scale) }
}
