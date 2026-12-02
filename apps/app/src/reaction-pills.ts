import type { MessageReaction } from '@kesha-antonov/react-native-chat'
import type { Member, Reaction } from '@phon/api-types'
import { authorName } from './channel-messages.ts'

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
    const people = peopleCount(count)
    return {
      emoji,
      count,
      isMine,
      label: isMine ? `${emoji}, ${people}, including you` : `${emoji}, ${people}`,
    }
  })
}

/** A count of people, as a pill's and a section's screen-reader label read it. */
function peopleCount(count: number): string {
  return count === 1 ? '1 person' : `${count} people`
}

/** One emoji's section in the who-reacted sheet. */
export interface ReactorSection {
  emoji: string
  /** What a screen reader reads for the section's emoji: the emoji and how many people used it. */
  heading: string
  /** The name of each person who used the emoji, in the order they reacted. */
  names: string[]
}

/**
 * The who-reacted sheet's sections for a message's reactions, one per emoji in the order the server
 * sent them. Each person is named the way the channel screen names authors (`authorName`): the
 * member by their own name from `/me`, anyone else from `names` (`channelNames`), and "Former
 * member" for a person neither names. Before the people list loads (`names` null) only the member
 * is listed, so nobody reads as a former member and no blank line shows.
 */
export function reactorNames(
  reactions: readonly Reaction[],
  me: Member,
  names: ReadonlyMap<string, string> | null,
): ReactorSection[] {
  return reactions.map(({ emoji, personIds }) => ({
    emoji,
    heading: `${emoji}, ${peopleCount(personIds.length)}`,
    names: personIds
      .map((personId) => authorName(personId, me, names))
      .filter((name) => name !== ''),
  }))
}
