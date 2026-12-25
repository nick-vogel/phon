/** What the app sends to ask whether a channel's connection still works (`apps/server/src/channel.ts`). */
export const PING = 'ping'
/** What the server answers a ping with, and greets each new socket with. */
export const PONG = 'pong'

/** How long a connection may be quiet before the app pings the server. */
const quietMs = 20_000
/** How long a ping waits before the connection is dead: as long as a send waits (`sendWaitMs`). */
const answerMs = 15_000
/** A wait that ends this late was stopped, as when the phone slept, so it says nothing. */
const lateMs = 1000

/** The check that one open channel socket still reaches its server. */
export interface SocketHeartbeat {
  /** The server sent something, a pong or a frame, so the connection works. */
  heard(data: string): void
  /** The socket is over: ping nothing more. */
  stop(): void
}

/**
 * Notices a connection that died without closing. Once it has been quiet for 20 seconds the server
 * is pinged, and with nothing heard for 15 more, `dead` is called once. It starts at the socket's
 * first pong: a server from before the ping sends none, so it is never pinged and its silence is
 * never taken for a dead connection.
 */
export function socketHeartbeat({ ping, dead }: { ping(): void; dead(): void }): SocketHeartbeat {
  let started = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const ask = () => {
    const due = Date.now() + answerMs
    ping()
    timer = setTimeout(() => {
      if (Date.now() - due > lateMs) ask()
      else dead()
    }, answerMs)
  }
  return {
    heard(data) {
      if (data === PONG) started = true
      if (!started) return
      clearTimeout(timer)
      timer = setTimeout(ask, quietMs)
    },
    stop() {
      started = false
      clearTimeout(timer)
    },
  }
}
