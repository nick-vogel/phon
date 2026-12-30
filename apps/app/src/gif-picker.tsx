import type { Gif, GifSearchResults } from '@phon/api-types'
import Search from 'lucide-react-native/icons/search'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  FlatList,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { ServerError, searchGifs, trendingGifs } from './api/client'
import { appendPage, GIF_SEARCH_PLACEHOLDER } from './gif-search'
import type { ThemeTokens } from './theme/theme'
import { useTheme } from './theme/use-theme'
import { FIELD_COLOURS } from './ui/control-colours'
import { GIF_PICKER_COLOURS } from './ui/screen-colours'

/**
 * How long typing pauses before a search goes, so a word typed is one search, not one a letter, and
 * a field cleared to type another word asks for no trending GIFs in between. Opening the sheet is not
 * typing, so its first request does not wait.
 */
const SEARCH_DELAY_MS = 300
const COLUMNS = 2

function isTurnedOff(error: unknown): boolean {
  return error instanceof ServerError && error.problem === 'turned-off'
}

/** A server from before the trending GIFs. It has none to show, which is not a failure. */
function isUnknown(error: unknown): boolean {
  return error instanceof ServerError && error.problem === 'not-found'
}

/** One page of the GIFs a search field's text asks for: the trending ones while it is empty. */
function gifsFor(text: string, page: number): Promise<GifSearchResults> {
  return text === '' ? trendingGifs(page) : searchGifs(text, page)
}

type Results =
  | { state: 'idle' }
  | { state: 'searching' }
  | { state: 'shown'; text: string; gifs: Gif[]; page: number; hasNext: boolean }
  | { state: 'failed' }

/**
 * The GIF keyboard: a sheet with a search field and the GIFs the server answers, two to a row,
 * the next page loaded at the end of the list. While the field is empty it shows the trending GIFs
 * (phon#130), or nothing when the server has none. A tap hands the GIF to `onPick` and closes the
 * sheet. It decides nothing: the server picks the GIFs and the file each one posts as. A search the
 * server answers turned off (phon#49) shows no error: it calls `onTurnedOff`, and the screen takes
 * GIF search away.
 */
export function GifPicker({
  visible,
  onPick,
  onClose,
  onTurnedOff,
}: {
  visible: boolean
  onPick: (gif: Gif) => void
  onClose: () => void
  onTurnedOff: () => void
}) {
  const [query, setQuery] = useState('')
  const text = query.trim()
  const [results, setResults] = useState<Results>({ state: 'idle' })
  // The search the shown results are for, the trending GIFs counting as one. An answer to any older
  // search is dropped.
  const searchRef = useRef(0)
  const loadingMore = useRef(false)
  const wasVisible = useRef(false)
  const { tokens, mode } = useTheme()
  const styles = useMemo(() => stylesFor(tokens), [tokens])
  const { width } = useWindowDimensions()
  const gap = tokens.spacing.sm
  const cell = (width - gap * (COLUMNS + 1)) / COLUMNS

  useEffect(() => {
    const search = ++searchRef.current
    const delay = visible && !wasVisible.current ? 0 : SEARCH_DELAY_MS
    wasVisible.current = visible
    if (!visible || text === '') setResults({ state: 'idle' })
    if (!visible) {
      setQuery('')
      return
    }
    const timer = setTimeout(() => {
      if (text !== '') setResults({ state: 'searching' })
      gifsFor(text, 1).then(
        (page) => {
          if (search !== searchRef.current) return
          // "No GIFs found" answers a search, and nobody searched.
          if (text === '' && page.gifs.length === 0) return
          setResults({
            state: 'shown',
            text,
            gifs: page.gifs,
            page: page.page,
            hasNext: page.hasNext,
          })
        },
        (error: unknown) => {
          if (search !== searchRef.current) return
          if (isTurnedOff(error)) onTurnedOff()
          else if (text !== '' || !isUnknown(error)) setResults({ state: 'failed' })
        },
      )
    }, delay)
    return () => clearTimeout(timer)
  }, [visible, text, onTurnedOff])

  const loadMore = () => {
    if (results.state !== 'shown' || !results.hasNext || loadingMore.current) return
    // The member typed on, and the GIFs for that are not here yet.
    if (results.text !== text) return
    const search = searchRef.current
    loadingMore.current = true
    gifsFor(text, results.page + 1)
      .then(
        (page) => {
          if (search !== searchRef.current) return
          setResults((current) =>
            current.state === 'shown'
              ? {
                  state: 'shown',
                  text,
                  gifs: appendPage(current.gifs, page),
                  page: page.page,
                  hasNext: page.hasNext,
                }
              : current,
          )
        },
        // A later page that fails leaves the shown GIFs; reaching the end again retries it.
        (error: unknown) => {
          if (search === searchRef.current && isTurnedOff(error)) onTurnedOff()
        },
      )
      .finally(() => {
        loadingMore.current = false
      })
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.sheet}>
        <View style={styles.header}>
          <View style={styles.field}>
            <View accessible={false}>
              <Search
                color={tokens[FIELD_COLOURS.placeholder]}
                size={tokens.iconSize.md}
                strokeWidth={2}
              />
            </View>
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={GIF_SEARCH_PLACEHOLDER}
              placeholderTextColor={tokens[FIELD_COLOURS.placeholder]}
              selectionColor={tokens[FIELD_COLOURS.cursor]}
              cursorColor={tokens[FIELD_COLOURS.cursor]}
              keyboardAppearance={mode}
              autoFocus
              autoCorrect={false}
              returnKeyType="search"
              style={styles.search}
            />
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={onClose}
            style={({ pressed }) => [styles.close, pressed && styles.pressed]}
          >
            <Text style={styles.closeText}>Cancel</Text>
          </Pressable>
        </View>
        {results.state === 'failed' && (
          <Text style={styles.line}>GIFs could not be loaded. Try again.</Text>
        )}
        {results.state === 'searching' && <Text style={styles.line}>Searching</Text>}
        {results.state === 'shown' && results.gifs.length === 0 && (
          <Text style={styles.line}>No GIFs found</Text>
        )}
        {results.state === 'shown' && (
          <FlatList
            data={results.gifs}
            keyExtractor={(gif) => gif.id}
            numColumns={COLUMNS}
            columnWrapperStyle={styles.row}
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
            onEndReached={loadMore}
            onEndReachedThreshold={0.5}
            renderItem={({ item }) => (
              <Pressable
                accessibilityRole="imagebutton"
                accessibilityLabel={item.title === '' ? 'GIF' : item.title}
                onPress={() => {
                  onPick(item)
                  onClose()
                }}
              >
                <Image
                  source={{ uri: item.preview.url }}
                  style={[
                    styles.preview,
                    { width: cell, height: (cell * item.preview.height) / item.preview.width },
                  ]}
                />
              </Pressable>
            )}
          />
        )}
      </SafeAreaView>
    </Modal>
  )
}

/**
 * The sheet fills the screen, so it keeps itself out of the status bar and the home indicator and
 * paints the background itself. The search field draws the shared field's colours, its glyph in
 * the placeholder's muted text, and Cancel is an accent text control at least the tap target big.
 */
function stylesFor(tokens: ThemeTokens) {
  const gap = tokens.spacing.sm
  return StyleSheet.create({
    sheet: { flex: 1, backgroundColor: tokens[GIF_PICKER_COLOURS.surface] },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap,
      paddingHorizontal: gap,
      paddingVertical: gap,
    },
    field: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: tokens.spacing.sm,
      minHeight: tokens.minTapTarget,
      paddingHorizontal: tokens.spacing.md,
      backgroundColor: tokens[FIELD_COLOURS.surface],
      borderWidth: 1,
      borderColor: tokens[FIELD_COLOURS.border],
      borderRadius: tokens.radius,
    },
    search: {
      flex: 1,
      paddingVertical: tokens.spacing.sm,
      color: tokens[FIELD_COLOURS.text],
      fontSize: tokens.type.body,
    },
    close: {
      minHeight: tokens.minTapTarget,
      minWidth: tokens.minTapTarget,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: tokens.spacing.sm,
    },
    pressed: { opacity: 0.7 },
    closeText: { color: tokens[GIF_PICKER_COLOURS.cancel], fontSize: tokens.type.body },
    line: {
      padding: tokens.spacing.lg,
      textAlign: 'center',
      color: tokens[GIF_PICKER_COLOURS.status],
      fontSize: tokens.type.body,
    },
    list: { padding: gap, gap },
    row: { gap },
    preview: { borderRadius: tokens.radius, backgroundColor: tokens.muted },
  })
}
