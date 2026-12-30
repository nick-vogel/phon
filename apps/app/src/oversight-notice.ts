import { acknowledgeOversightNotice, forgetMe, getMe, getOversightNotice } from './api/client'
import { bearerToken, subscribeSession } from './api/session'
import { askForChannelsEarly, dropEarlyChannels } from './early-channels'
import { store, useStore } from './store'

/**
 * Whether the signed-in person has seen the oversight notice, as the server says. The layout keeps
 * every channel behind it, so a person who has not seen it sees the notice first.
 */

export interface OversightNoticeState {
  /** False until the server has answered for the current session. */
  loaded: boolean
  seen: boolean
}

const state = store<OversightNoticeState>({ loaded: false, seen: false })
let loadingFor: string | null = null

// A new session is a new person, so what the last one saw goes with it.
subscribeSession(() => {
  if (bearerToken() === loadingFor) return
  loadingFor = null
  state.set({ loaded: false, seen: false })
})

/**
 * Asks the server once per session whether the person has seen the notice. A load that fails
 * shows the notice, which is the safe side: seeing it twice costs a tap.
 *
 * `atStart`, the member and their channel list are asked for at the same time, so the channel list
 * need not wait for one answer after another. Nothing shows them before the notice is settled, and
 * a person who still has to see it gets both asked for after they have.
 */
export function loadOversightNotice({ atStart }: { atStart: boolean }): void {
  const token = bearerToken()
  if (token === null || loadingFor === token) return
  loadingFor = token
  getOversightNotice()
    .then((notice) => {
      if (bearerToken() === token) settle(notice.seen)
    })
    .catch(() => {
      if (bearerToken() === token) settle(false)
    })
  if (!atStart) return
  // A failure is not lost here: `getMe()` keeps none, so the next caller asks again.
  void getMe()
  askForChannelsEarly()
}

function settle(seen: boolean): void {
  if (!seen) {
    dropEarlyChannels()
    forgetMe()
  }
  state.set({ loaded: true, seen })
}

/** Records with the server that the person saw the notice, then lets them on to their channels. */
export async function acknowledgeNotice(): Promise<void> {
  const token = bearerToken()
  await acknowledgeOversightNotice()
  if (bearerToken() === token) state.set({ loaded: true, seen: true })
}

/** The notice state, for the layout that guards the channel screens by it. */
export function useOversightNotice(): OversightNoticeState {
  return useStore(state)
}
