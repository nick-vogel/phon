import { useMemo } from 'react'
import { Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { ThemeTokens } from './theme/theme'
import { useTheme } from './theme/use-theme'
import { Button } from './ui/button'
import { ONE_TIME_SCREEN_COLOURS } from './ui/screen-colours'
import { headerlessPadding, type VerticalInsets } from './ui/screen-padding'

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
  const { tokens } = useTheme()
  const { top, bottom } = useSafeAreaInsets()
  const styles = useMemo(() => stylesFor(tokens, { top, bottom }), [tokens, top, bottom])
  const store = storeFor(Platform.OS)

  return (
    <View style={styles.frame}>
      <ScrollView contentContainerStyle={styles.screen}>
        <View style={styles.column}>
          <Text style={styles.title} accessibilityRole="header">
            Update Phon
          </Text>
          <Text style={styles.body}>This version of Phon is out of date and no longer works.</Text>
          {store.url === '' ? (
            <Text style={styles.body}>Update Phon from {store.name} to keep using it.</Text>
          ) : (
            <>
              <Text style={styles.body}>Update to the latest version to keep using Phon.</Text>
              <Button
                label={`Open ${store.name}`}
                onPress={() => void Linking.openURL(store.url)}
              />
            </>
          )}
        </View>
      </ScrollView>
    </View>
  )
}

/** Laid out as the oversight notice is: a centred column that scrolls at the largest text size. */
function stylesFor(tokens: ThemeTokens, insets: VerticalInsets) {
  const padding = headerlessPadding(tokens.spacing.xl, insets)
  return StyleSheet.create({
    frame: { flex: 1, backgroundColor: tokens[ONE_TIME_SCREEN_COLOURS.surface], ...padding.frame },
    screen: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', ...padding.content },
    column: { width: '100%', maxWidth: 400, gap: tokens.spacing.lg },
    title: {
      color: tokens[ONE_TIME_SCREEN_COLOURS.text],
      fontSize: tokens.type.title1,
      fontWeight: '700',
    },
    body: { color: tokens[ONE_TIME_SCREEN_COLOURS.text], fontSize: tokens.type.body },
  })
}
