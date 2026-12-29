import { useFocusEffect } from 'expo-router'
import { useCallback, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { ServerError } from './api/client'
import { subscribePushReceived } from './push'

export type ListLoad<T> =
  | { state: 'loading' }
  | { state: 'loaded'; list: T }
  | { state: 'failed'; message: string }

/**
 * A list an admin works through, which someone else can add to at any time. It is read again each
 * time the screen comes into view, when the app comes to the front on it, and when a push arrives.
 * Only the newest read's answer is drawn. A read nobody asked for leaves a loaded list as it was
 * when it fails, unless the server says this person may no longer read it.
 *
 * `reload` is for a read the person asked for, by a pull or a choice: that one tells its failure.
 * `read` and `describe` have to stay the same from one render to the next.
 */
export function useAdminList<T>(read: () => Promise<T>, describe: (error: unknown) => string) {
  const [load, setLoad] = useState<ListLoad<T>>({ state: 'loading' })
  const reads = useRef(0)
  // The newest read has no answer yet, and the person has not left the screen since it started.
  const reading = useRef(false)
  // The person asked for the newest list, so a read that fails is told until one lands.
  const asked = useRef(false)

  const refresh = useCallback(async () => {
    reads.current += 1
    const current = reads.current
    reading.current = true
    try {
      const list = await read()
      if (current !== reads.current) return
      reading.current = false
      asked.current = false
      setLoad({ state: 'loaded', list })
    } catch (error) {
      if (current !== reads.current) return
      reading.current = false
      const refused = error instanceof ServerError && error.problem === 'not-allowed'
      const keeps = !asked.current && !refused
      const failed: ListLoad<T> = { state: 'failed', message: describe(error) }
      setLoad((shown) => (keeps && shown.state === 'loaded' ? shown : failed))
    }
  }, [read, describe])

  // A read still waiting serves for coming into view and for coming to the front, but one from
  // before the person left may never answer, or answer with an older list, so the way back takes a
  // new one. So does a push: what it tells of may be newer than the read that waits.
  useFocusEffect(
    useCallback(() => {
      const come = () => {
        if (!reading.current) void refresh()
      }
      come()
      const foreground = AppState.addEventListener('change', (state) => {
        if (state === 'background') reading.current = false
        else if (state === 'active') come()
      })
      const unsubscribe = subscribePushReceived(() => void refresh())
      return () => {
        foreground.remove()
        unsubscribe()
        reading.current = false
      }
    }, [refresh]),
  )

  const reload = useCallback(async () => {
    asked.current = true
    await refresh()
  }, [refresh])

  return { load, reload }
}
