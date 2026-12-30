import type { Message, MessageImage } from '@phon/api-types'
import type { Schedule } from './channel-messages'

/**
 * How many photos download at once. The rest wait, so the photos on screen share the connection
 * with a few others and not with the channel's whole history.
 */
const DOWNLOADS_AT_ONCE = 4

/**
 * How long the other photos wait for the list to report the rows around the message a notification
 * opened. A list that reports none in that time does not keep the photos back.
 */
const rowsFallbackMs = 2000

/** A message with a photo. */
export type PhotoMessage = Message & { image: MessageImage }

/** The photos a chat screen still has to download, and which goes next. */
export interface PhotoQueue {
  /** An opening of the channel: downloads may start. */
  start(): void
  /**
   * The channel's messages now, oldest first, and the one a notification opened, if any. A photo
   * whose download failed is asked for again here, and at no other time.
   */
  update(messages: readonly Message[], openedAt?: string): void
  /** The IDs of the messages on screen now. */
  onScreen(messageIds: readonly string[]): void
  /** The screen left or the channel is gone: starts nothing more. What already runs still ends. */
  stop(): void
}

/**
 * Downloads each photo of a channel once, a few at a time: first the photo of the message a
 * notification opened, then those on screen, then the rest, each group from newest to oldest. When
 * that message is an older one, the others wait until the list reports the rows around it. The next
 * one is chosen when a download ends, so photos the person scrolls to go ahead of the ones still
 * waiting. A photo the phone already keeps waits for nothing, and all of those are shown in one
 * call. Pure apart from what it is given, so a test runs it without a phone.
 */
export function photoQueue({
  kept,
  download,
  show,
  schedule,
}: {
  /** The URI of a photo already on the phone, or null. */
  kept: (image: MessageImage) => string | null
  /** Downloads a message's photo and answers its URI. */
  download: (message: PhotoMessage) => Promise<string>
  /** Takes the URIs of photos now on the phone, by image ID. */
  show: (uris: ReadonlyMap<string, string>) => void
  schedule: Schedule
}): PhotoQueue {
  // The images shown or downloading, by ID. A failed one leaves it.
  const asked = new Set<string>()
  // The messages whose photos are still to download, newest first.
  let waiting: PhotoMessage[] = []
  let first: string | undefined
  // Whether the photo of `first` still has its turn at the front, which it gets once.
  let firstIsDue = false
  let shown: ReadonlySet<string> = new Set()
  let running = 0
  let stopped = true
  // Whether the list has reported the row of `first`, or was given up on.
  let settled = false
  // The wait for that report, while the other photos are held.
  let held: { cancel: () => void } | null = null

  const release = () => {
    held?.cancel()
    held = null
  }

  const hold = () => {
    const wait = { cancel: () => {} }
    held = wait
    wait.cancel = schedule(() => {
      if (held !== wait) return
      held = null
      settled = true
      next()
    }, rowsFallbackMs)
  }

  const next = () => {
    while (!stopped && running < DOWNLOADS_AT_ONCE) {
      const photo =
        (firstIsDue ? waiting.find(({ id }) => id === first) : undefined) ??
        (held === null ? (waiting.find(({ id }) => shown.has(id)) ?? waiting[0]) : undefined)
      if (photo === undefined) return
      if (photo.id === first) firstIsDue = false
      const { image } = photo
      waiting = waiting.filter((other) => other !== photo)
      asked.add(image.id)
      running += 1
      download(photo)
        .then(
          (uri) => show(new Map([[image.id, uri]])),
          () => {
            asked.delete(image.id)
          },
        )
        .finally(() => {
          running -= 1
          next()
        })
    }
  }

  return {
    start() {
      stopped = false
    },
    update(messages, openedAt) {
      if (stopped) return
      if (openedAt !== first) {
        release()
        first = openedAt
        firstIsDue = true
        settled = false
      }
      const notKept = new Set(waiting.map(({ image }) => image.id))
      waiting = []
      const onPhone = new Map<string, string>()
      for (const message of messages) {
        const { image } = message
        if (image === null || asked.has(image.id)) continue
        const uri = notKept.has(image.id) ? null : kept(image)
        if (uri === null) {
          waiting.unshift({ ...message, image })
        } else {
          asked.add(image.id)
          onPhone.set(image.id, uri)
        }
      }
      if (onPhone.size > 0) show(onPhone)
      if (first !== undefined && shown.has(first)) settled = true
      const row = messages.findIndex(({ id }) => id === first)
      if (row !== -1 && !waiting.some(({ id }) => id === first)) firstIsDue = false
      const opensAtOlder = row !== -1 && row < messages.length - 1
      if (settled || !opensAtOlder) release()
      else if (held === null) hold()
      next()
    },
    onScreen(messageIds) {
      if (stopped) return
      shown = new Set(messageIds)
      if (first === undefined || !shown.has(first)) return
      settled = true
      release()
      next()
    },
    stop() {
      stopped = true
      waiting = []
      shown = new Set()
      first = undefined
      release()
    },
  }
}

/**
 * The photo queue's own viewability config for the chat list, beside the read marker's
 * (`READ_MARKER_VIEWABILITY` says why each needs an `id`). Any pixel on screen counts.
 */
export const PHOTO_VIEWABILITY = { id: 'photos', viewAreaCoveragePercentThreshold: 0 }
