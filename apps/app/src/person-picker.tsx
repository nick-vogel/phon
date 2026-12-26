import type { Person } from '@phon/api-types'
import { useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { peopleMatching } from './person-search'
import { useTheme } from './theme/use-theme'
import { ListRow } from './ui/list-row'
import { SectionFooter } from './ui/section-header'
import { TextField } from './ui/text-field'
import { useAnnounced } from './use-announced'

const SEARCH_LABEL = 'Search people'
const NO_MATCH_TEXT = 'No one matches that name.'
/** One line for both reasons, since the server does not say which of the two it is. */
const CANNOT_JOIN_TEXT = "Under 18 or no birthdate on file, so they can't join a private channel."

/**
 * Picks people from the church's list, for a private channel's members. It shows everyone the
 * server listed, in the server's order, as one inset group of checkbox rows, and a picked row
 * draws the check mark, so the state shows by shape, not by colour alone. The server decides
 * whether the set is allowed.
 *
 * The search narrows the rows to the names that match, then the other people already picked, so a
 * match never sits below them, out of sight. It never changes who is picked (phon#129).
 *
 * Someone the server says cannot join a private channel stays in the list, greyed out and with the
 * reason, and takes no press (phon#131).
 */
export function PersonPicker({
  people,
  picked,
  onChange,
  onSearch,
}: {
  people: readonly Person[]
  picked: ReadonlySet<string>
  onChange: (picked: Set<string>) => void
  /** The search field took the focus, and the keyboard comes up under it. */
  onSearch: () => void
}) {
  const [query, setQuery] = useState('')
  const matching = useMemo(
    () => new Set(peopleMatching(people, query).map((person) => person.personId)),
    [people, query],
  )
  const shown = [
    ...people.filter(({ personId }) => matching.has(personId)),
    ...people.filter(({ personId }) => !matching.has(personId) && picked.has(personId)),
  ]
  const noMatch = people.length > 0 && matching.size === 0
  useAnnounced(noMatch ? NO_MATCH_TEXT : null)
  const { tokens } = useTheme()
  const styles = useMemo(
    () =>
      StyleSheet.create({
        search: { marginHorizontal: tokens.spacing.lg, marginBottom: tokens.spacing.md },
        noMatch: { marginBottom: tokens.spacing.md },
      }),
    [tokens],
  )

  const toggle = (personId: string) => {
    const next = new Set(picked)
    if (next.has(personId)) next.delete(personId)
    else next.add(personId)
    onChange(next)
  }

  return (
    <>
      <TextField
        accessibilityLabel={SEARCH_LABEL}
        value={query}
        onChangeText={setQuery}
        onFocus={onSearch}
        placeholder={SEARCH_LABEL}
        autoCapitalize="none"
        autoCorrect={false}
        clearButtonMode="while-editing"
        returnKeyType="search"
        style={styles.search}
      />
      {noMatch && (
        <View style={styles.noMatch}>
          <SectionFooter text={NO_MATCH_TEXT} />
        </View>
      )}
      {shown.map((person, index) => (
        <ListRow
          key={person.personId}
          title={person.name}
          subtitle={person.cannotJoinPrivate ? CANNOT_JOIN_TEXT : undefined}
          disabled={person.cannotJoinPrivate}
          muted={person.cannotJoinPrivate}
          checked={picked.has(person.personId)}
          choice="checkbox"
          onPress={() => toggle(person.personId)}
          first={index === 0}
          last={index === shown.length - 1}
        />
      ))}
    </>
  )
}
