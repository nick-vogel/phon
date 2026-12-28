import { useEffect } from 'react'
import { AccessibilityInfo } from 'react-native'

/** The text a line took off the screen in the update React is applying, or null between updates. */
let leaving: string | null = null

/**
 * Hands `text` to the screen reader each time it appears or changes, and nothing while it is null.
 * For an outcome line a screen shows after the person acts. A line that one update takes from one
 * place and draws in another, as when a form gives way to its result, has not appeared again: React
 * runs every cleanup of an update before its effects, so the new place finds the text in `leaving`.
 *
 * Announced, not an `accessibilityLiveRegion`: React Native 0.88.1 reads a live region on Android
 * only (`ViewAccessibility.js`), so VoiceOver would never hear the line. A line announced here sets
 * no live region, or TalkBack would speak it twice.
 */
export function useAnnounced(text: string | null): void {
  useEffect(() => {
    if (text === null) return
    if (text !== leaving) AccessibilityInfo.announceForAccessibility(text)
    return () => {
      leaving = text
      void Promise.resolve().then(() => {
        leaving = null
      })
    }
  }, [text])
}
