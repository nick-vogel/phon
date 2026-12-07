import { Linking, Platform, Text } from 'react-native'
import { Button } from './ui/button'
import { NoticeScreen, useNoticeBodyStyle } from './ui/notice-screen'

/**
 * Phon's store listings, which the update screen's button opens. Empty until the listings exist,
 * which waits on the D-U-N-S name change (phon#53): while a platform's is empty, its update screen
 * shows no button and tells the person to update from the store.
 */
export const STORE_URLS = { ios: '', android: '' } as const

/** The store a platform updates from: its name in a sentence, and its listing. */
function storeFor(os: typeof Platform.OS): { name: string; url: string } {
  return os === 'android'
    ? { name: 'Google Play', url: STORE_URLS.android }
    : { name: 'the App Store', url: STORE_URLS.ios }
}

/**
 * The update screen, which the root layout shows in place of every other screen once the server
 * says this app is below the minimum supported version (phon#46).
 */
export function UpdateScreen() {
  const body = useNoticeBodyStyle()
  const store = storeFor(Platform.OS)
  return (
    <NoticeScreen title="Update Phon">
      <Text style={body}>This version of Phon is out of date and no longer works.</Text>
      {store.url === '' ? (
        <Text style={body}>Update Phon from {store.name} to keep using it.</Text>
      ) : (
        <>
          <Text style={body}>Update to the latest version to keep using Phon.</Text>
          <Button label={`Open ${store.name}`} onPress={() => void Linking.openURL(store.url)} />
        </>
      )}
    </NoticeScreen>
  )
}
