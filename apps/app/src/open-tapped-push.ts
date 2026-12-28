import { router, usePathname } from 'expo-router'
import { useEffect } from 'react'
import { forgetMe, getChannels, getMe } from './api/client'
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
      (await wasPushOpened(tapped.id)) ? null : destinationOf(tapped.data),
    )
      .catch(() => null)
      .then((destination) => {
        if (stopped) return
        forget()
        if (destination === '/') router.dismissTo('/')
        else if (destination !== null) router.navigate(destination)
      })
    return () => {
      stopped = true
    }
  }, [tapped, ready, onNotice, signedOut])
}

/** Where the push leads, or null for a push that opens the app and nothing more. */
async function destinationOf(data: unknown): Promise<PushDestination | null> {
  const subject = pushSubject(data)
  if (subject === null) return null
  // The answer kept since the app started may be older than the role or the flag the push came by.
  forgetMe()
  const me = await getMe()
  if (me.flags?.release_push_taps !== true) return null
  const channels = subject.kind === 'message' ? (await getChannels()).channels : []
  return pushDestination(subject, me, channels)
}
