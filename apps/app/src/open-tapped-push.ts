import { router } from 'expo-router'
import { useEffect } from 'react'
import { getChannels, getMe } from './api/client'
import { PUSH_TAP_LIMIT_MS, withinLimit } from './api/time-limit'
import { forgetTappedPush, useTappedPush } from './push'
import { type PushDestination, pushDestination, pushSubject } from './tapped-push'

/**
 * Opens what a tapped notification is about, once, as soon as `ready` says the person is past every
 * screen that comes first. A tap while signed out is dropped: the next person to sign in here may
 * be someone else. So is one whose answer from the server fails or comes too late, and the app
 * stays as it was.
 */
export function useOpenTappedPush({ ready, signedOut }: { ready: boolean; signedOut: boolean }) {
  const tapped = useTappedPush()
  useEffect(() => {
    if (tapped === null) return
    if (signedOut) return forgetTappedPush()
    if (!ready) return
    let stopped = false
    void withinLimit(PUSH_TAP_LIMIT_MS, () => destinationOf(tapped.data))
      .catch(() => null)
      .then((destination) => {
        if (stopped) return
        forgetTappedPush()
        if (destination === '/') router.dismissTo('/')
        else if (destination !== null) router.navigate(destination)
      })
    return () => {
      stopped = true
    }
  }, [tapped, ready, signedOut])
}

/** Where the push leads, or null for a push that opens the app and nothing more. */
async function destinationOf(data: unknown): Promise<PushDestination | null> {
  const subject = pushSubject(data)
  if (subject === null) return null
  const me = await getMe()
  if (me.flags?.release_push_taps !== true) return null
  const channels = subject.kind === 'message' ? (await getChannels()).channels : []
  return pushDestination(subject, me, channels)
}
