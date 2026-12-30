import type { Gif, MessageImage } from '@phon/api-types'
import { Directory, File, Paths } from 'expo-file-system'
import { watchForUpdateRequired } from '../update-required'
import { serverHeaders } from './app-version'
import { imageUrl } from './client'
import { bearerToken } from './session'

/** The file extension for each image type the server serves. */
const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

/** The downloads still running, by image ID, so two screens showing one image fetch it once. */
const downloading = new Map<string, Promise<string>>()

/**
 * A posted image as a file on the device, downloaded once with the headers of every server call and
 * kept in the cache: an image ID never changes its bytes. Answers the file's URI, for the chat library,
 * whose photo viewer loads a URI with no headers and so could not open the server's URL itself.
 */
export function localImage(channelId: string, image: MessageImage): Promise<string> {
  const running = downloading.get(image.id)
  if (running !== undefined) return running
  const download = fetchOnce(channelId, image).finally(() => {
    downloading.delete(image.id)
  })
  downloading.set(image.id, download)
  return download
}

/** The URI of a posted image already on the device, or null when it has to be downloaded. */
export function keptImage(image: MessageImage): string | null {
  try {
    const file = new File(new Directory(Paths.cache, 'images'), fileName(image))
    return file.exists ? file.uri : null
  } catch {
    // The download then meets the same trouble, and fails as any other does.
    return null
  }
}

/** The name a posted image is kept under. */
function fileName(image: MessageImage): string {
  return `${encodeURIComponent(image.id)}.${EXTENSIONS[image.contentType] ?? 'img'}`
}

async function fetchOnce(channelId: string, image: MessageImage): Promise<string> {
  // The download hands the app no status on a failure, only a message that carries it.
  return keptFile('images', fileName(image), (partial) =>
    watchForUpdateRequired(
      File.downloadFileAsync(imageUrl(channelId, image.id), partial, {
        headers: serverHeaders(),
        idempotent: true,
      }),
    ),
  )
}

/**
 * A GIF picked from a search, as a file on the device, for `postImage` to upload as `image/gif`.
 * It downloads the `send` file the server chose from KLIPY's CDN, with no `Authorization` header:
 * the Phon session never goes to KLIPY. Kept in the cache by the GIF's ID, as a posted image is.
 */
export function localGif(gif: Gif): Promise<string> {
  return keptFile('gifs', `${encodeURIComponent(gif.id)}.gif`, (partial) =>
    File.downloadFileAsync(gif.send.url, partial, { idempotent: true }),
  )
}

/** The cache folders of what one session downloaded. */
const FOLDERS = ['images', 'gifs'] as const

/**
 * The URI of a file in a cache folder, downloaded first when it is not there. The download lands
 * under a temporary name, so a failed one never passes for the file. One that ends after its
 * session did is deleted and fails, since `forgetImages` has already run for that session.
 */
async function keptFile(
  folder: (typeof FOLDERS)[number],
  name: string,
  download: (partial: File) => Promise<File>,
): Promise<string> {
  const directory = new Directory(Paths.cache, folder)
  const file = new File(directory, name)
  if (file.exists) return file.uri
  directory.create({ intermediates: true, idempotent: true })
  const session = bearerToken()
  const downloaded = await download(new File(directory, `${name}.part`))
  if (bearerToken() !== session) {
    downloaded.delete()
    throw new Error(`The session ended while ${folder}/${name} was downloading`)
  }
  await downloaded.move(file)
  return file.uri
}

/**
 * Deletes every photo and GIF kept on the device, for when a session ends: the next person on this
 * phone has no right to them.
 */
export function forgetImages(): void {
  for (const folder of FOLDERS) {
    try {
      const directory = new Directory(Paths.cache, folder)
      if (directory.exists) directory.delete()
    } catch {
      // The next signed-out start tries again.
    }
  }
}
