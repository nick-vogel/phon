import type { Member, Message, ServerFrame } from '@phon/api-types'
import type { ChannelChatMessage } from './channel-messages'

/**
 * How long a send waits for the server's answer before it shows as not sent. A socket can stay
 * open after the phone has moved networks, and then no answer and no close ever come. An answer
 * that comes later still settles the send.
 */
export const sendWaitMs = 15_000

/**
 * A message the member sent that the server has not answered yet, or whose answer said it was not
 * sent. Its client ID goes on every try, so the server stores it once however often it is sent.
 */
export interface PendingSend {
  readonly clientId: string
  readonly body: string
  readonly mentions: readonly string[]
  readonly teamAnnouncement: boolean
  readonly urgent: boolean
  /** When the member sent it, in milliseconds. */
  readonly sentAt: number
  readonly state: 'sending' | 'not-sent'
  /** The try it is on, from 1, so the wait of an earlier try does not end a later one. */
  readonly attempt: number
  /** The try that waits out its `sendWaitMs` whatever its socket does (`socketDropped`). */
  readonly keptAttempt?: number
}

/**
 * Settles the sends a frame answers. The member's own stored message, new or updated, settles the
 * send with its client ID, and a `removed` frame with a client ID settles a send repeated after its
 * message was deleted. A message with no client ID, such as a posted image, settles nothing, even
 * with the same text. An `error` frame with a client ID marks that send not sent. Every other
 * frame, and any other person's message, changes nothing.
 */
export function settleByFrame(
  pending: readonly PendingSend[],
  frame: ServerFrame,
  meId: string | null,
): readonly PendingSend[] {
  if ((frame.type === 'message' || frame.type === 'updated') && frame.message.authorId === meId) {
    const { clientId } = frame.message
    if (clientId === undefined) return pending
    return pending.filter((send) => send.clientId !== clientId)
  }
  if (frame.type === 'removed' && frame.clientId !== undefined) {
    return pending.filter((send) => send.clientId !== frame.clientId)
  }
  if (frame.type === 'error' && frame.clientId !== undefined) {
    return notSent(pending, frame.clientId)
  }
  return pending
}

/**
 * Settles each send the history holds as stored: the member's own message there carries the client
 * ID it was sent with. A send whose answer a dropped socket lost is settled this way on the
 * reconnect, so a stored message never stays shown as not sent.
 */
export function settleByHistory(
  pending: readonly PendingSend[],
  history: readonly Message[],
  meId: string | null,
): readonly PendingSend[] {
  if (pending.length === 0) return pending
  const stored = ownClientIds(history, meId)
  if (stored.size === 0 || !pending.some((send) => stored.has(send.clientId))) return pending
  return pending.filter((send) => !stored.has(send.clientId))
}

function ownClientIds(history: readonly Message[], meId: string | null): Set<string> {
  return new Set(
    history.flatMap((message) =>
      message.authorId === meId && message.clientId !== undefined ? [message.clientId] : [],
    ),
  )
}

/**
 * Marks sends still waiting as not sent: every one, as when the member leaves, or the one with a
 * client ID, and only on its given try when one is given, as when that try's wait is over.
 */
export function notSent(
  pending: readonly PendingSend[],
  clientId?: string,
  attempt?: number,
): readonly PendingSend[] {
  return pending.map((send) =>
    send.state === 'sending' &&
    (clientId === undefined || send.clientId === clientId) &&
    (attempt === undefined || send.attempt === attempt)
      ? { ...send, state: 'not-sent' }
      : send,
  )
}

/**
 * Marks the sends still waiting as not sent when their socket drops, since no answer can come on it.
 * With `keepWaits`, as when a returning app gave up a silent connection, each keeps its current try's
 * wait instead, through later drops too: a reconnect can still show that the server stored it.
 */
export function socketDropped(
  pending: readonly PendingSend[],
  keepWaits: boolean,
): readonly PendingSend[] {
  return pending.map((send) => {
    if (send.state !== 'sending' || send.keptAttempt === send.attempt) return send
    return keepWaits ? { ...send, keptAttempt: send.attempt } : { ...send, state: 'not-sent' }
  })
}

/** A not-sent send, sending again on its next try. */
export function sendingAgain(
  pending: readonly PendingSend[],
  clientId: string,
): readonly PendingSend[] {
  return pending.map((send) =>
    send.clientId === clientId ? { ...send, state: 'sending', attempt: send.attempt + 1 } : send,
  )
}

/** Takes a send off the screen, as the member asks for one not sent. */
export function discard(pending: readonly PendingSend[], clientId: string): readonly PendingSend[] {
  return pending.filter((send) => send.clientId !== clientId)
}

/** The ID a pending send's row carries in the chat list, apart from every stored message's ID. */
function rowId(clientId: string): string {
  return `pending:${clientId}`
}

/**
 * The chat library's rows for the pending sends, newest first, to go before the stored messages:
 * each on the member's own side, marked as sending or not sent (`messageMarks`).
 */
export function pendingChatMessages(
  pending: readonly PendingSend[],
  me: Member,
): ChannelChatMessage[] {
  return pending
    .map(
      (send): ChannelChatMessage => ({
        _id: rowId(send.clientId),
        layout: { side: 'right', showName: false, showAvatar: false, showTime: true },
        text: send.body,
        createdAt: new Date(send.sentAt),
        user: { _id: me.personId, name: me.name },
        deleted: false,
        urgent: false,
        teamAnnouncement: false,
        pinned: false,
        mentionsMe: false,
        avatar: me.avatar ?? null,
        reactions: [],
        delivery: send.state,
        clientId: send.clientId,
      }),
    )
    .reverse()
}
