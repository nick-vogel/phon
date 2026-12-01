import { type MessageReactionsDisplayProps, ReactionIcon } from '@kesha-antonov/react-native-chat'
import { useMemo } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { ChannelChatMessage } from './channel-messages'
import { reactionPills } from './reaction-pills'
import type { ThemeTokens } from './theme/theme'
import { useTheme } from './theme/use-theme'
import { REACTION_PILL_COLOURS } from './ui/reaction-pill-colours'

/**
 * Phon's reactions display, the chat library's `reactions.renderReactions`: a row of pills under
 * the bubble, one per emoji with the count of people under it (`reactionPills`), never who
 * reacted. The row lines up with its bubble's side and wraps onto more rows when it does not fit.
 * The emoji and the count are never cut or shrunk, so they grow with Dynamic Type. Every colour
 * comes from the theme (`REACTION_PILL_COLOURS`).
 */

/** The emoji's size in a pill, as the library draws its own pills. */
const EMOJI_SIZE = 16

/** The width of a pill's edge. Every pill has one, so the member's own outline moves nothing. */
const EDGE = 1.5

function pillStyles(tokens: ThemeTokens) {
  const { unchosen, chosen, pressed } = REACTION_PILL_COLOURS
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: tokens.spacing.xs,
      paddingTop: tokens.spacing.xs,
    },
    left: { justifyContent: 'flex-start' },
    right: { justifyContent: 'flex-end' },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: tokens.spacing.xs,
      minHeight: 28,
      paddingHorizontal: tokens.spacing.sm,
      paddingVertical: 2,
      borderRadius: tokens.radius * 2,
      borderWidth: EDGE,
      backgroundColor: tokens[unchosen.surface],
      borderColor: tokens[unchosen.surface],
    },
    chosen: { backgroundColor: tokens[chosen.surface], borderColor: tokens[chosen.outline] },
    pressed: { backgroundColor: tokens[pressed.surface], borderColor: tokens[pressed.surface] },
    emoji: { fontSize: EMOJI_SIZE },
    count: { fontSize: tokens.type.footnote, fontWeight: '600' },
  })
}

function ReactionPillRow({
  reactions,
  currentUserId,
  position,
  onReactionPress,
  renderReactionIcon,
  readOnly,
}: MessageReactionsDisplayProps<ChannelChatMessage> & { readOnly: boolean }) {
  const { tokens } = useTheme()
  const styles = useMemo(() => pillStyles(tokens), [tokens])
  const pills = reactionPills(reactions, String(currentUserId ?? ''))
  return (
    <View style={[styles.row, position === 'left' ? styles.left : styles.right]}>
      {pills.map(({ emoji, count, isMine, label }) => (
        <Pressable
          key={emoji}
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ selected: isMine, disabled: readOnly }}
          disabled={readOnly}
          onPress={readOnly ? undefined : () => onReactionPress?.(emoji)}
          hitSlop={tokens.spacing.xs}
          style={({ pressed }) => [styles.pill, isMine && styles.chosen, pressed && styles.pressed]}
        >
          {({ pressed }) => {
            const state = pressed ? 'pressed' : isMine ? 'chosen' : 'unchosen'
            const color = tokens[REACTION_PILL_COLOURS[state].count]
            return (
              <>
                <ReactionIcon
                  emoji={emoji}
                  place="pill"
                  size={EMOJI_SIZE}
                  color={color}
                  isChosen={isMine}
                  renderReactionIcon={renderReactionIcon}
                  textStyle={styles.emoji}
                />
                <Text style={[styles.count, { color }]}>{count}</Text>
              </>
            )
          }}
        </Pressable>
      ))}
    </View>
  )
}

/**
 * `reactions.renderReactions`, made once per `readOnly`. Under oversight (`readOnly`) each pill
 * shows as a disabled button and a tap reaches nothing.
 */
export function reactionsDisplay({ readOnly }: { readOnly: boolean }) {
  return (props: MessageReactionsDisplayProps<ChannelChatMessage>) => (
    <ReactionPillRow {...props} readOnly={readOnly} />
  )
}
