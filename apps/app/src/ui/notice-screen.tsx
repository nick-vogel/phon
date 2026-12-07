import { type ReactNode, useMemo } from 'react'
import { ScrollView, StyleSheet, Text, type TextStyle, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { ThemeTokens } from '../theme/theme'
import { useTheme } from '../theme/use-theme'
import { ONE_TIME_SCREEN_COLOURS } from './screen-colours'
import { headerlessPadding, type VerticalInsets } from './screen-padding'

/**
 * A screen with no header that says one thing: its title and a column of paragraphs and buttons.
 * The column scrolls, so at the largest text size its last button is never cut off; at the default
 * size it sits in the middle. The oversight notice and the update screen.
 */
export function NoticeScreen({ title, children }: { title: string; children: ReactNode }) {
  const { tokens } = useTheme()
  const { top, bottom } = useSafeAreaInsets()
  const styles = useMemo(() => screenStyles(tokens, { top, bottom }), [tokens, top, bottom])
  return (
    <View style={styles.frame}>
      <ScrollView contentContainerStyle={styles.screen}>
        <View style={styles.column}>
          <Text style={styles.title} accessibilityRole="header">
            {title}
          </Text>
          {children}
        </View>
      </ScrollView>
    </View>
  )
}

/** The style of a notice screen's paragraphs. */
export function useNoticeBodyStyle(): TextStyle {
  const { tokens } = useTheme()
  return { color: tokens[ONE_TIME_SCREEN_COLOURS.text], fontSize: tokens.type.body }
}

function screenStyles(tokens: ThemeTokens, insets: VerticalInsets) {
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
  })
}
