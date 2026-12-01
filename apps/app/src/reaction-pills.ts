import type { MessageReaction } from '@kesha-antonov/react-native-chat'

/**
 * What the reactions display under a message draws, decided here so a Node test can hold it: the
 * display (`src/chat-reactions.tsx`) imports `react-native`, which the Node runner cannot load.
 */

/** One emoji's pill under a message. */
export interface ReactionPill {
  emoji: string
  /** The number of people under the emoji. */
  count: number
  /**
   * The member's own reaction is in it, by the rule a tap applies (`hasReacted`), so a tap on it
   * takes the reaction back.
   */
  isMine: boolean
  /** What a screen reader reads for the pill: its emoji, its count, and whether the member is in it. */
  label: string
}

/**
 * The pills for a message's reactions, one per emoji in the order the server sent them, for the
 * member whose person ID is `personId`. A pill shows a count, never who reacted.
 */
export function reactionPills(
  reactions: readonly MessageReaction[],
  personId: string,
): ReactionPill[] {
  return reactions.map(({ emoji, userIds }) => {
    const count = userIds.length
    const isMine = userIds.some((userId) => String(userId) === personId)
    const people = count === 1 ? '1 person' : `${count} people`
    return {
      emoji,
      count,
      isMine,
      label: isMine ? `${emoji}, ${people}, including you` : `${emoji}, ${people}`,
    }
  })
}
