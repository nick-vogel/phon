import type { ChannelList } from '@phon/api-types'
import { router, usePathname } from 'expo-router'
import { useEffect } from 'react'
import { channelRequestCount, channelsChanged, getChannels, readMeAgain } from './api/client'
import { PUSH_TAP_LIMIT_MS, withinLimit } from './api/time-limit'
import { markPushOpened, wasPushOpened } from './opened-push'
import { forgetTappedPush, useTappedPush } from './push'
import { type PushDestination, pushDestination, pushSubject } from './tapped-push'

/**
 * Opens what a tapped notification is about, once, as soon as `ready` says the person is past every
 * screen that comes first. A tap while signed out is dropped: the next person to sign in here may
 * be someone else. So is one whose answer from the server fails or comes too late, and one the phone
 * hands over a second time, and the app stays as it was.
 */
export function useOpenTappedPush({ ready, signedOut }: { ready: boolean; signedOut: boolean }) {
  const tapped = useTappedPush()
  // `ready` turns true as the person accepts the notice, before the router has left its screen, and
  // that leaving would replace a screen opened under it.
  const onNotice = usePathname() === '/oversight-notice'
  useEffect(() => {
    if (tapped === null) return
    const forget = () => {
      forgetTappedPush()
      void markPushOpened(tapped.id)
    }
    if (signedOut) return forget()
    if (!ready || onNotice) return
    let stopped = false
    void withinLimit(PUSH_TAP_LIMIT_MS, async () =>
      (await wasPushOpened(tapped.id)) ? null : openingOf(tapped.data),
    )
      .catch(() => null)
      .then((opening) => {
        if (stopped) return
        forget()
        if (opening === null) return
        const { destination, asked } = opening
        if (destination !== '/') return router.navigate(destination)
        if (asked !== null && asked.request === channelRequestCount()) channelsChanged(asked.list)
        router.dismissTo('/')
      })
    return () => {
      stopped = true
    }
  }, [tapped, ready, onNotice, signedOut])
}

interface Opening {
  destination: PushDestination
  /** The channels the destination was chosen by, and which request of the app's they answer. */
  asked: { list: ChannelList; request: number } | null
}

/** What the push opens, or null for a push that opens the app and nothing more. */
async function openingOf(data: unknown): Promise<Opening | null> {
  const subject = pushSubject(data)
  if (subject === null) return null
  // The answer kept since the app started may be older than the role or the flag the push came by.
  const me = await readMeAgain()
  if (me.flags?.release_push_taps !== true) return null
  if (subject.kind !== 'message') {
    return { destination: pushDestination(subject, me, []), asked: null }
  }
  const answer = getChannels()
  const request = channelRequestCount()
  const list = await answer
  return { destination: pushDestination(subject, me, list.channels), asked: { list, request } }
}
