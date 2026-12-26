import type { Report } from '@phon/api-types'
import { useFocusEffect } from 'expo-router'
import { useCallback, useMemo, useRef, useState } from 'react'
import { AppState, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { closeReport, getReports, ServerError } from '../src/api/client'
import { reportRows } from '../src/report-rows'
import type { ThemeTokens } from '../src/theme/theme'
import { useTheme } from '../src/theme/use-theme'
import { ListRow } from '../src/ui/list-row'
import { SECTION_COLOURS } from '../src/ui/list-row-colours'
import { SectionFooter, SectionHeader } from '../src/ui/section-header'

type Load =
  | { state: 'loading' }
  | { state: 'loaded'; reports: Report[] }
  | { state: 'failed'; message: string }

/**
 * The open reports, newest first, as the server sends them to an admin or chat admin: the channel,
 * the reported message and its author, who reported it and when. An admin sees a message removed
 * since, marked; a chat admin is told it has since been deleted. Close report takes a report off
 * the list for everyone. The list is read again each time the screen comes into view and when the
 * app comes back to the front on it, and stays as it was when that read fails.
 */
export default function Reports() {
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [refreshing, setRefreshing] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const { tokens } = useTheme()
  const styles = useMemo(() => stylesFor(tokens), [tokens])

  // A pull or a closed report can start a read while another runs: only the newest one's answer is
  // drawn.
  const reads = useRef(0)
  // The newest read has no answer yet, and the person has not left the screen since it started.
  const reading = useRef(false)
  // The person asked for the newest list, so a read that fails is told until one lands.
  const asked = useRef(false)
  const refresh = useCallback(async () => {
    reads.current += 1
    const current = reads.current
    reading.current = true
    try {
      const { reports } = await getReports()
      if (current !== reads.current) return
      reading.current = false
      asked.current = false
      setLoad({ state: 'loaded', reports })
    } catch (error) {
      if (current !== reads.current) return
      reading.current = false
      // A list that has loaded stays through a failed read nobody asked for, unless the server
      // says this person may no longer read it.
      const keeps = !asked.current && !refused(error)
      const failed: Load = { state: 'failed', message: describe(error) }
      setLoad((shown) => (keeps && shown.state === 'loaded' ? shown : failed))
    }
  }, [])

  // The list is read when the screen comes into view, the first time included, and when the app
  // comes to the front on it. A read still waiting serves for both, but one from before the person
  // left may never answer, or answer with an older list, so the way back takes a new one.
  useFocusEffect(
    useCallback(() => {
      const come = () => {
        if (!reading.current) void refresh()
      }
      come()
      const foreground = AppState.addEventListener('change', (state) => {
        if (state === 'background') reading.current = false
        else if (state === 'active') come()
      })
      return () => {
        foreground.remove()
        reading.current = false
      }
    }, [refresh]),
  )

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    setNotice(null)
    asked.current = true
    await refresh()
    setRefreshing(false)
  }, [refresh])

  const onClose = useCallback(
    async (reportId: string) => {
      setNotice(null)
      try {
        await closeReport(reportId)
      } catch {
        setNotice('The report could not be closed. Try again.')
      }
      asked.current = true
      await refresh()
    },
    [refresh],
  )

  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={tokens[SECTION_COLOURS.note]}
        />
      }
    >
      {notice !== null && (
        <View style={styles.top}>
          <SectionFooter tone="error" live text={notice} />
        </View>
      )}
      {load.state === 'loading' && (
        <View style={styles.top}>
          <SectionFooter text={'Loading reports'} />
        </View>
      )}
      {load.state === 'failed' && (
        <View style={styles.top}>
          <SectionFooter text={load.message} />
        </View>
      )}
      {load.state === 'loaded' && load.reports.length === 0 && (
        <View style={styles.top}>
          <SectionFooter text={'No open reports.'} />
        </View>
      )}
      {load.state === 'loaded' &&
        load.reports.map((report) => {
          const rows = reportRows(report)
          return (
            <View key={report.reportId}>
              <SectionHeader title={`# ${report.channelName}`} />
              <ListRow
                title={rows.message.title}
                subtitle={rows.message.subtitle ?? undefined}
                first
              />
              <ListRow title={rows.reported.title} subtitle={rows.reported.subtitle} />
              <ListRow
                title="Close report"
                accessibilityLabel={`Close the report on ${report.authorName}'s message`}
                action
                onPress={() => void onClose(report.reportId)}
                last
              />
            </View>
          )
        })}
    </ScrollView>
  )
}

/** The server says this person may not read the reports. */
function refused(error: unknown): boolean {
  return error instanceof ServerError && error.problem === 'not-allowed'
}

function describe(error: unknown): string {
  if (refused(error)) {
    return 'Only admins and chat admins can see reports.'
  }
  return 'Reports could not be loaded. Pull down to try again.'
}

/** The page under the groups, which scrolls and pulls to refresh. */
function stylesFor(tokens: ThemeTokens) {
  return StyleSheet.create({
    page: { flex: 1, backgroundColor: tokens[SECTION_COLOURS.surface] },
    content: { flexGrow: 1, paddingBottom: tokens.spacing.xl },
    top: { marginTop: tokens.spacing.sm },
    group: { marginTop: tokens.spacing.xl },
  })
}
