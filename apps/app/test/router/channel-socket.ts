import type { ClientFrame, ServerFrame } from '@phon/api-types'
import { act } from 'expo-router/testing-library'
import { NO_LONGER_A_MEMBER } from '../../src/channel-close'

/**
 * The channel's WebSocket for a router test: `fakes.ts` leaves it to the test that reaches it, and
 * this is the stand-in every router test of a channel shares. A test calls `installChannelSocket`
 * before it starts the app; every socket the channel screen opens from then on is a fake that
 * opens, so the screen reads its history and sends frames, until the test drops the connection,
 * after which no socket opens and a send finds none open. Each frame the screen sends is recorded
 * as the server would read it.
 */

/** What a test reads and does through the installed fake. */
export interface ChannelSocketRecorder {
  /** Every frame the screen sent, on any of its sockets, in order, as the server parses it. */
  readonly sent: ClientFrame[]
  /** Delivers a frame from the server on the newest socket, as a live broadcast does. */
  deliver(frame: ServerFrame): Promise<void>
  /**
   * The phone loses its connection: the newest socket drops, and every socket the screen opens
   * after it closes without connecting.
   */
  drop(): Promise<void>
  /** The server closes the newest socket, since the person was taken out of the channel. */
  evict(): Promise<void>
  /** The phone has its connection back: every socket the screen opens from now on opens. */
  restore(): void
  /** Every socket the screen opens from now on stays connecting until `accept`. */
  hold(): void
  /** The newest socket, held while connecting, opens, and so does every later one. */
  accept(): Promise<void>
  /**
   * The newest socket's connection dies without closing: it stays open, and nothing the server
   * sends reaches the phone. Every socket the screen opens after it works.
   */
  goSilent(): void
  /** How many pings the screen sent, on any of its sockets. */
  pings(): number
  /** The headers of each socket's upgrade, in the order the screen opened them. */
  readonly upgradeHeaders: Record<string, string>[]
  /**
   * The server refuses every upgrade from now on, as an app below the minimum version is refused:
   * each socket closes without connecting, with the reason the native client reports.
   */
  refuseUpgrades(reason: string): void
}

/** A close the server did not ask for, as a dropped connection reports it. */
const ABNORMAL_CLOSURE = 1006

/**
 * Replaces the global `WebSocket` with the fake. Each socket opens, as the server accepts it, until
 * the test calls `drop`. The server greets each socket with a `pong` and answers each `ping` with
 * one.
 */
export function installChannelSocket(): ChannelSocketRecorder {
  let behaviour: 'opens' | 'never-opens' | 'holds' = 'opens'
  let refusal: string | undefined
  let pings = 0
  const sent: ClientFrame[] = []
  const upgradeHeaders: Record<string, string>[] = []
  const sockets: FakeChannelSocket[] = []

  class FakeChannelSocket {
    static readonly CONNECTING = 0
    static readonly OPEN = 1
    static readonly CLOSING = 2
    static readonly CLOSED = 3
    readyState = FakeChannelSocket.CONNECTING
    silent = false
    onopen: (() => void) | null = null
    onmessage: ((event: { data: unknown }) => void) | null = null
    onclose: ((event: { code?: number; reason?: string }) => void) | null = null

    constructor(_url: string, _protocols: unknown, options?: { headers?: Record<string, string> }) {
      sockets.push(this)
      upgradeHeaders.push(options?.headers ?? {})
      // The screen sets its handlers after the constructor returns, as with a real socket. A
      // promise, since `renderRouter` turns on Jest's fake timers and a timer would wait on them.
      void Promise.resolve().then(() => {
        if (this.readyState !== FakeChannelSocket.CONNECTING || behaviour === 'holds') return
        if (behaviour === 'opens') {
          this.accepted()
        } else {
          this.readyState = FakeChannelSocket.CLOSED
          this.onclose?.({ code: ABNORMAL_CLOSURE, reason: refusal })
        }
      })
    }

    accepted() {
      this.readyState = FakeChannelSocket.OPEN
      this.onopen?.()
      this.onmessage?.({ data: 'pong' })
    }

    send(data: string) {
      if (data === 'ping') {
        pings += 1
        if (!this.silent) void Promise.resolve().then(() => this.onmessage?.({ data: 'pong' }))
        return
      }
      sent.push(JSON.parse(data) as ClientFrame)
    }

    close(code?: number) {
      if (this.readyState === FakeChannelSocket.CLOSED) return
      this.readyState = FakeChannelSocket.CLOSED
      void Promise.resolve().then(() => this.onclose?.({ code }))
    }
  }

  globalThis.WebSocket = FakeChannelSocket as unknown as typeof WebSocket

  /** The newest socket, which must be open. */
  const open = (): FakeChannelSocket => {
    const socket = sockets.at(-1)
    if (socket?.readyState !== FakeChannelSocket.OPEN) throw new Error('No open channel socket')
    return socket
  }

  return {
    sent,
    upgradeHeaders,
    refuseUpgrades(reason) {
      behaviour = 'never-opens'
      refusal = reason
    },
    async deliver(frame) {
      const socket = open()
      await act(async () => {
        socket.onmessage?.({ data: JSON.stringify(frame) })
      })
    },
    goSilent() {
      open().silent = true
    },
    pings: () => pings,
    hold() {
      behaviour = 'holds'
    },
    async accept() {
      const socket = sockets.at(-1)
      if (socket?.readyState !== FakeChannelSocket.CONNECTING) throw new Error('No held socket')
      behaviour = 'opens'
      await act(async () => {
        socket.accepted()
      })
    },
    async evict() {
      const socket = open()
      await act(async () => {
        socket.readyState = FakeChannelSocket.CLOSED
        socket.onclose?.({ code: NO_LONGER_A_MEMBER })
      })
    },
    restore() {
      behaviour = 'opens'
      refusal = undefined
    },
    async drop() {
      const socket = open()
      behaviour = 'never-opens'
      await act(async () => {
        socket.readyState = FakeChannelSocket.CLOSED
        socket.onclose?.({ code: ABNORMAL_CLOSURE })
      })
    },
  }
}
