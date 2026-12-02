import { useMemo } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import type { ReactorSection } from './reaction-pills'
import type { ThemeTokens } from './theme/theme'
import { useTheme } from './theme/use-theme'
import { REACTORS_SHEET_COLOURS } from './ui/screen-colours'

/** The title's native ID, which names the sheet for a screen reader. */
const TITLE_ID = 'reactors-sheet-title'

/** The tallest the card grows, as a share of the screen, before its names scroll. */
const LIST_MAX_HEIGHT = '70%'

function stylesFor(tokens: ThemeTokens) {
  const { surface, title, heading, name } = REACTORS_SHEET_COLOURS
  return StyleSheet.create({
    overlay: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      padding: tokens.spacing.lg,
    },
    card: {
      alignSelf: 'stretch',
      maxHeight: LIST_MAX_HEIGHT,
      backgroundColor: tokens[surface],
      borderRadius: tokens.radius * 2,
      padding: tokens.spacing.md,
      gap: tokens.spacing.sm,
    },
    title: { color: tokens[title], fontSize: tokens.type.headline, fontWeight: '600' },
    list: { gap: tokens.spacing.md },
    section: { gap: tokens.spacing.xs },
    emoji: { color: tokens[heading], fontSize: tokens.type.headline },
    name: { color: tokens[name], fontSize: tokens.type.body },
  })
}

/**
 * The small sheet over the chat that lists who reacted to a message: for each emoji, the names of
 * the people who used it (`reactorNames`). It shows while `sections` is not null. A tap outside it,
 * Android's back, or VoiceOver's escape gesture calls `onClose`. VoiceOver stays inside it while it
 * is open. Text is never cut: the names scroll when they do not fit.
 */
export function ReactorsSheet({
  sections,
  onClose,
}: {
  sections: readonly ReactorSection[] | null
  onClose: () => void
}) {
  const { tokens } = useTheme()
  const styles = useMemo(() => stylesFor(tokens), [tokens])
  return (
    <Modal visible={sections !== null} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        {/* Behind the card, so a tap outside it closes the sheet and a tap on it does not. */}
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
        />
        <View
          style={styles.card}
          accessibilityViewIsModal
          aria-labelledby={TITLE_ID}
          onAccessibilityEscape={onClose}
        >
          <Text nativeID={TITLE_ID} accessibilityRole="header" style={styles.title}>
            Who reacted
          </Text>
          <ScrollView contentContainerStyle={styles.list}>
            {sections?.map(({ emoji, heading, names }) => (
              <View key={emoji} style={styles.section}>
                <Text accessibilityRole="header" accessibilityLabel={heading} style={styles.emoji}>
                  {emoji}
                </Text>
                {names.map((name, index) => (
                  // Two former members share a name, so a name's place keys it.
                  // biome-ignore lint/suspicious/noArrayIndexKey: each section is redrawn whole.
                  <Text key={index} style={styles.name}>
                    {name}
                  </Text>
                ))}
              </View>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  )
}
