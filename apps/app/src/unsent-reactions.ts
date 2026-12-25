import type { Message } from '@phon/api-types'
import { type ChannelChatMessage, hasReacted } from './channel-messages.ts'

/**
 * A reaction the member added or took off that no answer of the server's has settled yet. `wanted`
 * is what the tap asked for: true to add it, false to take it off. It is `not-sent` when no socket
 * took it, when the server refused it, or when the socket closed before an answer came.
 */
export interface ReactionTry {
  readonly messageId: string
  readonly emoji: string
  readonly wanted: boolean
  readonly state: 'sending' | 'not-sent'
}

/** Records a tap, in place of an earlier one on the same message and emoji. */
export function tried(tries: readonly ReactionTry[], latest: ReactionTry): readonly ReactionTry[] {
  return [
    ...tries.filter(
      ({ messageId, emoji }) => messageId !== latest.messageId || emoji !== latest.emoji,
    ),
    latest,
  ]
}

/** Marks every reaction still waiting as not sent, since no answer can come on a closed socket. */
export function reactionsLost(tries: readonly ReactionTry[]): readonly ReactionTry[] {
  return tries.map((reaction) => ({ ...reaction, state: 'not-sent' as const }))
}

/**
 * Marks the oldest reaction still waiting as not sent, for an `error` frame with no client ID. The
 * frame names no reaction, and the server answers what one socket sends in the order it arrives.
 */
export function reactionRefused(tries: readonly ReactionTry[]): readonly ReactionTry[] {
  const oldest = tries.find(({ state }) => state === 'sending')
  if (oldest === undefined) return tries
  return tries.map((reaction) =>
    reaction === oldest ? { ...reaction, state: 'not-sent' as const } : reaction,
  )
}

/**
 * Drops each reaction the server's own set for its message now agrees with. A message the screen
 * does not hold settles nothing.
 */
export function settleReactions(
  tries: readonly ReactionTry[],
  messages: readonly Message[],
  personId: string,
): readonly ReactionTry[] {
  const waiting = tries.filter(({ messageId, emoji, wanted }) => {
    const message = messages.find(({ id }) => id === messageId)
    return message === undefined || hasReacted(message, personId, emoji) !== wanted
  })
  return waiting.length === tries.length ? tries : waiting
}

/**
 * The chat rows with each reaction that was not sent on its message, so its pill says so
 * (`reactionPills`). One nobody else used gets a pill with nobody under it. A row with none is
 * passed on as it is, and so is a deleted message, which shows no reactions (`toChatMessages`).
 */
export function withUnsentReactions(
  rows: ChannelChatMessage[],
  tries: readonly ReactionTry[],
  personId: string,
): ChannelChatMessage[] {
  const unsent = tries.filter(({ state }) => state === 'not-sent')
  if (unsent.length === 0) return rows
  return rows.map((row) => {
    if (row.deleted) return row
    const reactions = row.reactions ?? []
    const emojis = unsent
      .filter(({ messageId, emoji, wanted }) => {
        const people = reactions.find((reaction) => reaction.emoji === emoji)?.userIds ?? []
        return messageId === row._id && people.includes(personId) !== wanted
      })
      .map(({ emoji }) => emoji)
    if (emojis.length === 0) return row
    const unused = emojis.filter((emoji) => !reactions.some((shown) => shown.emoji === emoji))
    return {
      ...row,
      unsentReactions: emojis,
      reactions: [...reactions, ...unused.map((emoji) => ({ emoji, userIds: [] }))],
    }
  })
}
