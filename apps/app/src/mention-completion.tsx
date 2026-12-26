import type { ChannelPeople } from '@phon/api-types'
import { useMemo } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { ThemeTokens } from './theme/theme'
import { useTheme } from './theme/use-theme'
import { MENTION_LIST_COLOURS } from './ui/screen-colours'

/** One person an @mention can reach, as `GET /channels/:channelId/people` lists them. */
export type MentionablePerson = ChannelPeople['people'][number]

/** The most people the completion list shows at once. */
const MAX_SUGGESTIONS = 5

/**
 * The @mention being typed at the end of the composer's text: all that follows its last `@`, spaces
 * included, or null when that `@` starts no word, as in an email address, or a space follows it.
 * `mentionSuggestions` decides whether it still names anyone.
 */
export function mentionQuery(text: string): string | null {
  const match = /(?:^|\s)@([^\s@][^@]*)?$/.exec(text)
  return match === null ? null : (match[1] ?? '')
}

/** A name or a query as they are compared: in one case, with no accents. */
function folded(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

/**
 * The people whose names match an @mention being typed, the ones whose names start with it first,
 * in the server's order. The signed-in person is left out: they never mention themselves. A query
 * of one word matches anywhere in a name. One with a space matches only from the start of a word
 * of the name, so the list does not stay open over ordinary text that follows an `@`.
 */
export function mentionSuggestions(
  people: readonly MentionablePerson[],
  query: string,
  selfId: string | null,
): MentionablePerson[] {
  const wanted = folded(query)
  const others = people
    .filter((person) => person.personId !== selfId)
    .map((person) => ({ person, name: folded(person.name) }))
  const starts = others.filter(({ name }) => name.startsWith(wanted))
  const contains = others.filter(
    ({ name }) =>
      !name.startsWith(wanted) && name.includes(wanted.includes(' ') ? ` ${wanted}` : wanted),
  )
  return [...starts, ...contains].slice(0, MAX_SUGGESTIONS).map(({ person }) => person)
}

/** The composer's text with the @mention being typed, spaces included, replaced by `@<name> `. */
export function completeMention(text: string, person: MentionablePerson): string {
  return `${text.slice(0, text.lastIndexOf('@'))}@${person.name} `
}

/**
 * Whether the text's last `@` is a mention already picked, with a space after its name: what
 * follows is ordinary text, even where another person's name goes on from the picked one. The same
 * name earlier in the text is the picked one instead, and this `@` starts a new mention.
 */
export function mentionPicked(text: string, picked: ReadonlyMap<string, string>): boolean {
  const at = text.lastIndexOf('@')
  return [...picked.values()].some(
    (name) => text.startsWith(`@${name} `, at) && !text.slice(0, at).includes(`@${name}`),
  )
}

/**
 * The people picked from the completion list whose `@<name>` is still in the text, in the order
 * picked. The server checks them again and keeps only those the channel's members include.
 */
export function mentionedIds(text: string, picked: ReadonlyMap<string, string>): string[] {
  return [...picked].filter(([, name]) => text.includes(`@${name}`)).map(([personId]) => personId)
}

/** The completion list, shown above the composer while an @mention is being typed. */
export function MentionSuggestions({
  suggestions,
  onPick,
}: {
  suggestions: readonly MentionablePerson[]
  onPick: (person: MentionablePerson) => void
}) {
  const { tokens } = useTheme()
  const styles = useMemo(() => mentionStyles(tokens), [tokens])
  if (suggestions.length === 0) return null
  return (
    <View style={styles.list} accessibilityLabel="People to mention">
      {suggestions.map((person) => (
        <Pressable
          key={person.personId}
          accessibilityRole="button"
          onPress={() => onPick(person)}
          style={styles.row}
        >
          <Text style={styles.name}>@{person.name}</Text>
        </Pressable>
      ))}
    </View>
  )
}

function mentionStyles(tokens: ThemeTokens) {
  return StyleSheet.create({
    list: { paddingHorizontal: 12, paddingVertical: 4, gap: 2 },
    row: { minHeight: 40, justifyContent: 'center' },
    name: { color: tokens[MENTION_LIST_COLOURS.name], fontSize: 16 },
  })
}
