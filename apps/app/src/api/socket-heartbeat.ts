import { sendWaitMs } from '../pending-sends.ts'

/** What the app sends to ask whether a channel's connection still works (`apps/server/src/channel.ts`). */
export const PING = 'ping'
/** What the server answers a ping with, and greets each new socket with. */
export const PONG = 'pong'

/** How long a connection may be quiet before the app pings the server. */
const quietMs = 20_000
/** How long a ping waits before the connection is dead: as long as a send waits (`sendWaitMs`). */
const answerMs = 15_000
/** How long the ping sent as the app comes back waits before the connection is dead. */
const wakeAnswerMs = 5000
/** A wait that ends this late was stopped, as when the phone slept, so it says nothing. */
const lateMs = 1000

/** The check that one open channel socket still reaches its server. */
export interface SocketHeartbeat {
  /** The server sent something, a pong or a frame, so the connection works. */
  heard(data: string): void
  /** A message went out, with the client ID the server's answer to it carries. */
  sent(clientId: string): void
  /**
   * The app came back to the foreground: ping at once, and with no answer within 5 seconds the
   * connection is dead. A check that already runs keeps its deadline, unless the phone slept past
   * it: then it is asked again.
   */
  wake(): void
  /** The socket is over: ping nothing more. */
  stop(): void
}

/**
 * Notices a connection that died without closing. Once it has been quiet for 20 seconds the server
 * is pinged, and with nothing heard for 15 more, `dead` is called once. It starts at the socket's
 * first pong: a server from before the ping sends none, so it is never pinged and its silence is
 * never taken for a dead connection. `dead` is told whether the check on `wake` was running, whichever
 * of the two gave up.
 *
 * The check on `wake` runs beside that one and is stricter. Only the pong to its own ping ends it,
 * since frames and older pongs can have been waiting on the phone since before the connection died.
 * It never cuts a message's wait for its answer short: while one waits, the check waits with it.
 */
export function socketHeartbeat({
  ping,
  dead,
}: {
  ping(): void
  dead(checkingReturn: boolean): void
}): SocketHeartbeat {
  let started = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let wakeTimer: ReturnType<typeof setTimeout> | undefined
  // The server answers each ping with one pong, in order, so counting both tells whose pong came.
  let pings = 0
  let pongs = 0
  let wakePing = 0
  let wakeDue: number | undefined
  // When the wait of each message still without an answer ends, by its client ID.
  const sendWaits = new Map<string, number>()
  const sendPing = () => {
    pings += 1
    ping()
  }
  const clearWakeCheck = () => {
    clearTimeout(wakeTimer)
    wakeTimer = undefined
    wakeDue = undefined
  }
  const sleptPastWakeCheck = () => wakeDue !== undefined && Date.now() - wakeDue > lateMs
  const stop = () => {
    started = false
    clearTimeout(timer)
    clearWakeCheck()
  }
  const end = () => {
    const checkingReturn = wakeTimer !== undefined
    stop()
    dead(checkingReturn)
  }
  const ask = () => {
    const due = Date.now() + answerMs
    sendPing()
    timer = setTimeout(() => {
      if (Date.now() - due > lateMs) ask()
      else end()
    }, answerMs)
  }
  const waitForWakePong = (ms: number) => {
    wakeDue = Date.now() + ms
    wakeTimer = setTimeout(() => {
      const sendLeft = Math.max(...sendWaits.values()) - Date.now()
      if (sleptPastWakeCheck()) askOnWake()
      else if (sendLeft > 0) waitForWakePong(sendLeft)
      else end()
    }, ms)
  }
  const askOnWake = () => {
    clearWakeCheck()
    sendPing()
    wakePing = pings
    waitForWakePong(wakeAnswerMs)
  }
  return {
    heard(data) {
      if (data === PONG) {
        // The first pong is the server's greeting and answers no ping.
        if (started) pongs += 1
        started = true
        if (pongs >= wakePing) clearWakeCheck()
      } else {
        for (const clientId of sendWaits.keys()) {
          if (data.includes(clientId)) sendWaits.delete(clientId)
        }
      }
      if (!started) return
      clearTimeout(timer)
      timer = setTimeout(ask, quietMs)
    },
    sent(clientId) {
      sendWaits.set(clientId, Date.now() + sendWaitMs)
    },
    wake() {
      if (started && (wakeTimer === undefined || sleptPastWakeCheck())) askOnWake()
    },
    stop,
  }
}
