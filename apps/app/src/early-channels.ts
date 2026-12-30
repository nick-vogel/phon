import type { ChannelList } from '@phon/api-types'
import { getChannels, subscribeChannelsChanged } from './api/client'
import { subscribeSession } from './api/session'
import { NOTICE_LIMIT_MS } from './api/time-limit'

/**
 * The channel list asked for at the app's start, while the server is still asked whether the person
 * has seen the oversight notice. Only the channel list screen takes it, once, for its first load.
 * Everything else that needs the channels, a tapped notification included, asks the server itself.
 */

let early: { askedAt: number; list: Promise<ChannelList> } | null = null

/** Asks for the channel list now, for the channel list screen to take when it opens. */
export function askForChannelsEarly(): void {
  const list = getChannels()
  // Whoever takes the list hears of a failure. One that nobody takes is dropped in silence.
  list.catch(() => {})
  early = { askedAt: Date.now(), list }
}

/** Forgets the early list, so the channel list screen asks the server itself. */
export function dropEarlyChannels(): void {
  early = null
}

/**
 * The early list, its failure included, or null when there is none to use: it was taken or dropped,
 * or it was asked for longer ago than the start waits for the notice, as when the app opened on
 * another screen.
 */
export function takeEarlyChannels(): Promise<ChannelList> | null {
  const taken = early
  early = null
  return taken !== null && Date.now() - taken.askedAt < NOTICE_LIMIT_MS ? taken.list : null
}

// A new session is a new person, and a change to the channels makes the list an old one.
subscribeSession(dropEarlyChannels)
subscribeChannelsChanged(dropEarlyChannels)
