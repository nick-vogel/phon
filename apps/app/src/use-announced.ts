import { useEffect } from 'react'
import { AccessibilityInfo } from 'react-native'

/**
 * Hands `text` to the screen reader each time it appears or changes, and nothing while it is null.
 * For an outcome line a screen shows after the person acts.
 *
 * Announced, not an `accessibilityLiveRegion`: React Native 0.88.1 reads a live region on Android
 * only (`ViewAccessibility.js`), so VoiceOver would never hear the line.
 */
export function useAnnounced(text: string | null): void {
  useEffect(() => {
    if (text !== null) AccessibilityInfo.announceForAccessibility(text)
  }, [text])
}
