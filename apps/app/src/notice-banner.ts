import { NOT_LOADED_NOTICE } from './channel-close.ts'
import type { PendingSend } from './pending-sends.ts'

/**
 * Which notices the channel screen shows, decided from what is true now. The screen keeps facts,
 * the connection and the channel's reads (`ChannelFacts`) and the latest other notice
 * (`ChannelNotice`), and this module turns them into banners. So the connection's notice needs no
 * clearing of its own: it goes when the drop or the failed read is over.
 */

/** What the channel screen knows of its connection and its reads in one opening. */
export interface ChannelFacts {
  /** The notice of the drop the connection has not come back from, or null while it is up. */
  dropped: string | null
  /** The history landed in this opening. It stays true through a drop. */
  historyLoaded: boolean
  /**
   * The history's latest read failed, and none has landed since. It holds while the read is taken
   * again and across a reconnect. A read that fails while the connection is down does not count on
   * a channel that is loaded: the drop says it already, and the reconnect reads the history again.
   */
  historyFailing: boolean
  /** The signed-in member's read failed, and none has landed. No message shows without it. */
  memberFailing: boolean
}

/** The facts at the start of an opening. */
export const OPENING_FACTS: ChannelFacts = {
  dropped: null,
  historyLoaded: false,
  historyFailing: false,
  memberFailing: false,
}

/** A notice about something other than the connection or the reads. */
export interface ChannelNotice {
  text: string
  /** It says there is no connection, so it goes once the connection is back. */
  offline?: boolean
  /** The send it is about: it goes once that send is no longer shown as not sent. */
  clientId?: string
  /** A server's refusal that names no send: it goes once the next message or reaction goes out. */
  untilNextTry?: boolean
}

/**
 * The look a notice takes. `connection`: the live connection or the channel's read failed, drawn
 * with a dropped-connection icon. `info`: any other notice, such as a send refused or a report
 * taken, drawn with an information icon, so the kind does not rest on colour.
 */
export type NoticeTone = 'connection' | 'info'

/** One banner the channel screen draws. */
export interface NoticeBanner {
  /** The notice, word for word. */
  text: string
  tone: NoticeTone
  /** Whether the banner offers Reconnect. */
  reconnect: boolean
}

/**
 * What the connection or the reads have to say now, or null. A channel that is showing says "could
 * not be loaded" only while it is connected, since through a drop the drop is what is wrong. A
 * channel that never loaded says so whether or not it is connected.
 */
export function connectionNotice(facts: ChannelFacts): string | null {
  const { dropped, historyLoaded, historyFailing, memberFailing } = facts
  const showing = historyLoaded && !memberFailing
  if ((historyFailing || memberFailing) && (dropped === null || !showing)) return NOT_LOADED_NOTICE
  return dropped
}

/** Whether a notice about a send still holds: that send is still shown as not sent. */
function holds(notice: ChannelNotice, pending: readonly PendingSend[]): boolean {
  const { clientId } = notice
  if (clientId === undefined) return true
  return pending.some((send) => send.clientId === clientId && send.state === 'not-sent')
}

/**
 * The banners the channel screen draws, top first. The connection's carries Reconnect, and another
 * notice goes under it rather than in its place. A send or reaction refused for want of a
 * connection says what a drop's notice says, so it takes that one's place, Reconnect included.
 */
export function noticeBanners(
  facts: ChannelFacts,
  notice: ChannelNotice | null,
  pending: readonly PendingSend[],
): NoticeBanner[] {
  const connection = connectionNotice(facts)
  const other = notice !== null && holds(notice, pending) ? notice : null
  if (other?.offline && connection !== null && connection === facts.dropped) {
    return [{ text: other.text, tone: 'info', reconnect: true }]
  }
  const banners: NoticeBanner[] = []
  if (connection !== null) banners.push({ text: connection, tone: 'connection', reconnect: true })
  if (other !== null) banners.push({ text: other.text, tone: 'info', reconnect: false })
  return banners
}
