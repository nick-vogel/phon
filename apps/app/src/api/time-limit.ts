/**
 * How long the launch waits for the oversight notice, and the notice's button for its answer. A
 * network that takes a request and never answers it would otherwise hold either one for as long as
 * the phone's own limit, a minute or more.
 */
export const NOTICE_LIMIT_MS = 10_000

/**
 * How long a sign out waits, from the confirm to the signed-out screen: as long as the notice's
 * button, since the person watches a spinner here too. A slow connection has time to answer.
 */
export const SIGN_OUT_LIMIT_MS = 10_000

/**
 * How much of `SIGN_OUT_LIMIT_MS` the phone's push token may take. It is read from the phone's own
 * storage, so a read this late is stuck, and the rest of the limit is left for the server.
 */
export const PUSH_TOKEN_LIMIT_MS = 2_000

/**
 * How long a read of the signed-in member may go with nothing arriving. The launch gives the
 * oversight notice as long, and both answers are a few short fields.
 */
export const MEMBER_LIMIT_MS = 10_000

/**
 * How long a tap on a notification waits for what it opens. The app shows its own screen meanwhile,
 * and a person who has moved on by then is not taken away from what they are doing.
 */
export const PUSH_TAP_LIMIT_MS = 5_000

/**
 * How long the sender's own photo waits for its upload's answer, which says that the phone holds the
 * file already, before it is downloaded as anyone else's is.
 */
export const OWN_UPLOAD_LIMIT_MS = 2_000

/**
 * Runs a request and fails when it has not finished within `ms`, its answer's body included. The
 * request's signal is aborted then, so the phone drops it, and the wait ends whether or not the
 * platform heeds the signal. A request that calls `restart` as parts of its answer arrive has `ms`
 * from each part instead.
 */
export async function withinLimit<T>(
  ms: number,
  request: (signal: AbortSignal, restart: () => void) => Promise<T>,
): Promise<T> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  let start = () => {}
  const limit = new Promise<never>((_resolve, reject) => {
    start = () => {
      timer = setTimeout(() => {
        reject(new Error(`No answer within ${ms} ms`))
        controller.abort()
      }, ms)
    }
  })
  const restart = () => {
    // A part that comes after the limit passed starts no new wait.
    if (controller.signal.aborted) return
    clearTimeout(timer)
    start()
  }
  start()
  try {
    return await Promise.race([request(controller.signal, restart), limit])
  } finally {
    clearTimeout(timer)
  }
}
