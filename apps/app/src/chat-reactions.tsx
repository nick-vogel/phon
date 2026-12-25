import { type MessageReactionsDisplayProps, ReactionIcon } from '@kesha-antonov/react-native-chat'
// The library's pill registry, which its main entry does not export. The package has no exports
// map, so its file path reaches it.
import { ReactionPillRefsContext } from '@kesha-antonov/react-native-chat/lib/Reactions/pillRegistry'
import {
  type ComponentRef,
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Animated, { useAnimatedRef } from 'react-native-reanimated'
import type { ChannelChatMessage } from './channel-messages'
import { type ReactionPill as Pill, reactionPills } from './reaction-pills'
import type { ThemeTokens } from './theme/theme'
import { useTheme } from './theme/use-theme'
import { REACTION_PILL_COLOURS } from './ui/reaction-pill-colours'

/**
 * Phon's reactions display, the chat library's `reactions.renderReactions`: a row of pills under
 * the bubble, one per emoji with the count of people under it (`reactionPills`), and Not sent on
 * one whose tap did not go out, never who
 * reacted; a long press lists who did (`src/reactors-sheet.tsx`). The row lines up with its bubble's side and wraps onto more rows when it does not fit.
 * The emoji and the count are never cut or shrunk, so they grow with Dynamic Type. Every colour
 * comes from the theme (`REACTION_PILL_COLOURS`). Each pill registers its emoji's box with the
 * bubble's pill registry, so a reaction picked in the reaction bar flies to the pill it lands in.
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

/** The screen-reader action on each pill that opens the who-reacted sheet, as a long press does. */
const SHOW_REACTORS = { name: 'showReactors', label: 'Show who reacted' } as const

/**
 * Takes the height of the pill row under a bubble, each time it is laid out, so the avatar can sit
 * beside the bubble rather than beside the pills (`src/chat-bubbles.tsx`).
 */
export const PillRowHeight = createContext<((height: number) => void) | null>(null)

type PillStyles = ReturnType<typeof pillStyles>

/**
 * One pill. Its emoji's box goes in the bubble's pill registry under its emoji, where the
 * library's overlay looks for the pill a picked reaction lands in, as the library's own pills do.
 * There is no registry outside the bubble in the list, so the lifted copy in the overlay never
 * takes its place.
 */
function ReactionPill({
  emoji,
  count,
  isMine,
  text,
  label,
  message,
  styles,
  onReactionPress,
  renderReactionIcon,
  readOnly,
  onShowReactors,
}: Pill &
  Pick<
    MessageReactionsDisplayProps<ChannelChatMessage>,
    'message' | 'onReactionPress' | 'renderReactionIcon'
  > & {
    styles: PillStyles
    readOnly: boolean
    onShowReactors: (message: ChannelChatMessage) => void
  }) {
  const { tokens } = useTheme()
  const pillRefs = useContext(ReactionPillRefsContext)
  const emojiRef = useAnimatedRef<Animated.View>()
  useLayoutEffect(() => {
    if (!pillRefs) return
    pillRefs.set(emoji, emojiRef)
    return () => {
      if (pillRefs.get(emoji) === emojiRef) pillRefs.delete(emoji)
    }
  }, [pillRefs, emoji, emojiRef])
  // A pill for a reaction not sent can have nobody under it, so there is nobody to list.
  const noReactors = readOnly || count === 0
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: isMine, disabled: readOnly }}
      disabled={readOnly}
      onPress={readOnly ? undefined : () => onReactionPress?.(emoji)}
      onLongPress={noReactors ? undefined : () => onShowReactors(message)}
      accessibilityActions={noReactors ? undefined : [SHOW_REACTORS]}
      onAccessibilityAction={
        noReactors
          ? undefined
          : ({ nativeEvent }) => {
              if (nativeEvent.actionName === SHOW_REACTORS.name) onShowReactors(message)
            }
      }
      // Half the row's gap, so two neighbours' touch areas meet in it and neither takes the other's tap.
      hitSlop={tokens.spacing.xs / 2}
      style={({ pressed }) => [styles.pill, isMine && styles.chosen, pressed && styles.pressed]}
    >
      {({ pressed }) => {
        const state = pressed ? 'pressed' : isMine ? 'chosen' : 'unchosen'
        const color = tokens[REACTION_PILL_COLOURS[state].count]
        return (
          <>
            <Animated.View ref={emojiRef} collapsable={false}>
              <ReactionIcon
                emoji={emoji}
                place="pill"
                size={EMOJI_SIZE}
                color={color}
                isChosen={isMine}
                renderReactionIcon={renderReactionIcon}
                textStyle={styles.emoji}
              />
            </Animated.View>
            <Text style={[styles.count, { color }]}>{text}</Text>
          </>
        )
      }}
    </Pressable>
  )
}

function ReactionPillRow({
  message,
  reactions,
  currentUserId,
  position,
  onReactionPress,
  renderReactionIcon,
  readOnly,
  onShowReactors,
}: MessageReactionsDisplayProps<ChannelChatMessage> & {
  readOnly: boolean
  onShowReactors: (message: ChannelChatMessage) => void
}) {
  const { tokens } = useTheme()
  const styles = useMemo(() => pillStyles(tokens), [tokens])
  const pills = reactionPills(reactions, String(currentUserId ?? ''), message.unsentReactions)
  const row = useRef<ComponentRef<typeof View>>(null)
  const onHeight = useContext(PillRowHeight)
  // Read before the frame is drawn, so the avatar never shows beside the pills first. `onLayout`
  // follows a change that renders nothing here, such as a new text size.
  useLayoutEffect(() => {
    row.current?.measure((_x, _y, _width, height) => onHeight?.(height))
  })
  return (
    <View
      ref={row}
      onLayout={({ nativeEvent }) => onHeight?.(nativeEvent.layout.height)}
      style={[styles.row, position === 'left' ? styles.left : styles.right]}
    >
      {pills.map((pill) => (
        <ReactionPill
          key={pill.emoji}
          {...pill}
          message={message}
          styles={styles}
          onReactionPress={onReactionPress}
          renderReactionIcon={renderReactionIcon}
          readOnly={readOnly}
          onShowReactors={onShowReactors}
        />
      ))}
    </View>
  )
}

/**
 * `reactions.renderReactions`, made once per `readOnly` and `onShowReactors`. A long press on a
 * pill, or the screen-reader action "Show who reacted" on it, hands its message to
 * `onShowReactors`. Under oversight (`readOnly`) each pill shows as a disabled button and neither
 * a tap nor a long press reaches anything.
 */
export function reactionsDisplay({
  readOnly,
  onShowReactors,
}: {
  readOnly: boolean
  onShowReactors: (message: ChannelChatMessage) => void
}) {
  return (props: MessageReactionsDisplayProps<ChannelChatMessage>) => (
    <ReactionPillRow {...props} readOnly={readOnly} onShowReactors={onShowReactors} />
  )
}
