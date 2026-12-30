import type { ServerFrame } from '@phon/api-types'
import { noteUpdateRequiredMessage } from '../update-required.ts'
import type { ChannelSocketHandlers } from './channel-socket'
import { PONG, socketHeartbeat } from './socket-heartbeat.ts'

/** What a channel socket's platform events do, and the app's own close. */
export interface ChannelSocketEvents {
  opened(): void
  message(data: unknown): void
  /** A message went out on the socket, with its client ID. */
  sent(clientId: string): void
  /** The app came back to the foreground: check that the connection still works. */
  wake(): void
  /** The platform closed the socket, with the close code and reason when it reports them. */
  closed(code: number | undefined, reason?: string): void
  /** The app closes the socket: no event of it is passed on from now. */
  close(): void
}

/**
 * Turns one channel socket's platform events into the screen's handlers. `closeSocket` closes the
 * platform socket. Once the app closes the socket, nothing of it reaches the screen: Android cannot
 * cancel an upgrade still connecting, so a socket the app closed then can still open, and that
 * socket is closed again as it opens rather than taken for the live one.
 *
 * `ping` asks the server for a pong. A connection that stops answering has died without closing
 * (`socketHeartbeat`): the screen is told it dropped, and nothing more of the socket reaches it.
 */
export function channelSocketEvents(
  handlers: ChannelSocketHandlers,
  closeSocket: () => void,
  ping: () => void,
): ChannelSocketEvents {
  let opened = false
  let closedByApp = false
  const close = () => {
    closedByApp = true
    heartbeat.stop()
    closeSocket()
  }
  const heartbeat = socketHeartbeat({
    ping,
    dead(checkingReturn) {
      close()
      handlers.onClose(true, undefined, checkingReturn)
    },
  })
  return {
    opened() {
      if (closedByApp) {
        closeSocket()
        return
      }
      opened = true
      handlers.onOpen()
    },
    message(data) {
      if (closedByApp || typeof data !== 'string') return
      heartbeat.heard(data)
      if (data === PONG) return
      let frame: ServerFrame
      try {
        frame = JSON.parse(data) as ServerFrame
      } catch {
        return
      }
      handlers.onFrame(frame)
    },
    sent: heartbeat.sent,
    wake: heartbeat.wake,
    closed(code, reason) {
      heartbeat.stop()
      // A refused upgrade never opens, and only its reason carries the status.
      if (!opened && reason !== undefined) noteUpdateRequiredMessage(reason)
      if (!closedByApp) handlers.onClose(opened, code, false)
    },
    close,
  }
}
