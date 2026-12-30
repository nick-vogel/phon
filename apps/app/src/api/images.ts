import type { Gif, MessageImage } from '@phon/api-types'
import { Directory, File, Paths } from 'expo-file-system'
import { watchForUpdateRequired } from '../update-required'
import { serverHeaders } from './app-version'
import { imageUrl, postImage } from './client'
import { bearerToken, subscribeSession } from './session'
import { OWN_UPLOAD_LIMIT_MS, withinLimit } from './time-limit'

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
 * With `own`, for an image of this member's own message, it copies the file this phone sent instead
 * when it can (`copySent`).
 */
export function localImage(channelId: string, image: MessageImage, own = false): Promise<string> {
  const running = downloading.get(image.id)
  if (running !== undefined) return running
  const download = fetchOnce(channelId, image, own).finally(() => {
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

async function fetchOnce(channelId: string, image: MessageImage, own: boolean): Promise<string> {
  const name = fileName(image)
  return keptFile('images', name, async (partial, session) => {
    if (own && (await copySent(channelId, image.id, partial, session))) return partial
    if (bearerToken() !== session) {
      throw new Error(`The session ended while images/${name} was loading`)
    }
    // The download hands the app no status on a failure, only a message that carries it.
    return watchForUpdateRequired(
      File.downloadFileAsync(imageUrl(channelId, image.id), partial, {
        headers: serverHeaders(),
        idempotent: true,
      }),
    )
  })
}

/**
 * A GIF picked from a search, as a file on the device, for `sendImage` to upload as `image/gif`.
 * It downloads the `send` file the server chose from KLIPY's CDN, with no `Authorization` header:
 * the Phon session never goes to KLIPY. Kept in the cache by the GIF's ID, as a posted image is.
 */
export function localGif(gif: Gif): Promise<string> {
  return keptFile('gifs', `${encodeURIComponent(gif.id)}.gif`, (partial) =>
    File.downloadFileAsync(gif.send.url, partial, { idempotent: true }),
  )
}

/** An image this phone is sending: its file, and the image the server's answer names, or null. */
interface Upload {
  channelId: string
  uri: string
  session: string | null
  posted: Promise<MessageImage | null>
}

/** The current session's uploads whose image is not in the cache yet. */
const uploads = new Set<Upload>()

subscribeSession(() => {
  const current = bearerToken()
  for (const upload of uploads) {
    if (upload.session !== current) uploads.delete(upload)
  }
})

/**
 * Posts an image as `postImage` does, and keeps a copy of its file as the posted image, so the
 * sender's phone does not download it. The copy is not waited for, and a failed one is no failure
 * of the post. An answer that comes after its session ended keeps nothing.
 */
export async function sendImage(...post: Parameters<typeof postImage>): Promise<void> {
  const [channelId, { uri }] = post
  const session = bearerToken()
  const posting = postImage(...post)
  const posted = posting.then(({ message }) => message.image).catch(() => null)
  const upload = { channelId, uri, session, posted }
  uploads.add(upload)
  void posted
    .then(async (image) => {
      if (image !== null && bearerToken() === session) await localImage(channelId, image, true)
    })
    .catch(() => {})
    .finally(() => uploads.delete(upload))
  await posting
}

/**
 * Copies the file this phone sent as an image to `partial`, and answers whether it did. The live
 * message usually comes before the upload's answer, and only the answer says which file the image
 * is, so this waits for the uploads running to the channel, `OWN_UPLOAD_LIMIT_MS` at most.
 */
async function copySent(
  channelId: string,
  imageId: string,
  partial: File,
  session: string | null,
): Promise<boolean> {
  const running = [...uploads].filter(
    (upload) => upload.channelId === channelId && upload.session === session,
  )
  if (running.length === 0) return false
  let unsubscribe = () => {}
  try {
    const uri = await withinLimit(
      OWN_UPLOAD_LIMIT_MS,
      () =>
        new Promise<string | null>((resolve) => {
          unsubscribe = subscribeSession(() => {
            if (bearerToken() !== session) resolve(null)
          })
          const answers = running.map(async ({ uri, posted }) => {
            if ((await posted)?.id === imageId) resolve(uri)
          })
          void Promise.all(answers).then(() => resolve(null))
        }),
    )
    if (uri === null || bearerToken() !== session) return false
    await new File(uri).copy(partial, { overwrite: true })
    return true
  } catch {
    return false
  } finally {
    unsubscribe()
  }
}

/** The cache folders of what one session downloaded or sent. */
const FOLDERS = ['images', 'gifs'] as const

/**
 * The URI of a file in a cache folder, downloaded first when it is not there. The download lands
 * under a temporary name, so a failed one never passes for the file. One that ends after its
 * session did is deleted and fails, since `forgetImages` has already run for that session.
 */
async function keptFile(
  folder: (typeof FOLDERS)[number],
  name: string,
  download: (partial: File, session: string | null) => Promise<File>,
): Promise<string> {
  const directory = new Directory(Paths.cache, folder)
  const file = new File(directory, name)
  if (file.exists) return file.uri
  directory.create({ intermediates: true, idempotent: true })
  const session = bearerToken()
  const downloaded = await download(new File(directory, `${name}.part`), session)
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
