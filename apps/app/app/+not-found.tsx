import { Redirect } from 'expo-router'

/**
 * A link the app has no screen for opens the root path instead of Expo Router's "Unmatched Route"
 * page, and the layout's guards decide from there: the sign-in screen for a signed-out person, the
 * channels or the screen before them for a signed-in one.
 */
export default function NotFound() {
  return <Redirect href="/" />
}
