/**
 * How long the launch waits for the oversight notice, and the notice's button for its answer. A
 * network that takes a request and never answers it would otherwise hold either one for as long as
 * the phone's own limit, a minute or more.
 */
export const NOTICE_LIMIT_MS = 10_000

/**
 * Runs a request and fails when it has not finished within `ms`, its answer's body included. The
 * request's signal is aborted then, so the phone drops it, and the wait ends whether or not the
 * platform heeds the signal.
 */
export async function withinLimit<T>(
  ms: number,
  request: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`No answer within ${ms} ms`))
      controller.abort()
    }, ms)
  })
  try {
    return await Promise.race([request(controller.signal), limit])
  } finally {
    clearTimeout(timer)
  }
}
