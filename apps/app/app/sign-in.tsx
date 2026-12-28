import { type Href, useRouter } from 'expo-router'
import { useMemo, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { type ConnectOutcome, connectChurch, type SignInOutcome, signIn } from '../src/api/sign-in'
import { clearSyncAccountConnected, useSyncAccountConnected } from '../src/sync-account-connected'
import type { ThemeTokens } from '../src/theme/theme'
import { useTheme } from '../src/theme/use-theme'
import { Button } from '../src/ui/button'
import { headerlessPadding, type VerticalInsets } from '../src/ui/screen-padding'
import { useAnnounced } from '../src/use-announced'

/** How a flow ended. A connect that failed has a line of its own, so it is told from a sign-in. */
type Outcome = SignInOutcome | ConnectOutcome | 'connect-failed'

/** What the screen says after a sign-in or a connect that did not finish. */
const OUTCOME_TEXT: Record<Exclude<Outcome, 'signed-in'>, string> = {
  'not-known':
    'Phon does not know you for this church yet. Ask your church to add you to a team in Planning Center. If you are a Planning Center administrator setting Phon up for your church, connect your church instead.',
  'not-administrator':
    'Only a Planning Center administrator of your church can connect it to Phon.',
  'not-eligible': 'Phon cannot add you as an admin of this church.',
  cancelled: 'Sign-in was cancelled.',
  failed: 'Could not sign in. Please try again.',
  'connect-failed': 'Could not connect your church. Please try again.',
}

/** What the screen says when the sync account screen returns after a connect that finished. */
const SYNC_CONNECTED_TEXT =
  'The sync account is connected. Your volunteers can sign in after the next roster sync, within 15 minutes.'

/**
 * The sign-in screen: the Planning Center sign-in first, and what came of it in plain words, then
 * always the email code sign-in for a person whose only login is Church Center. At the bottom, in
 * the order an administrator setting Phon up does them, always the two setup actions under a note
 * that says who they are for: connect the church, which makes a Planning Center administrator an
 * admin, the first or one more, even when the roster sync already knows them as a member (phon#4),
 * then connect the church's sync account. A finished sign-in or church connect saves the session,
 * and the layout's guards then show the channels.
 * Back from a sync account connect that finished, it says so in place of any earlier outcome,
 * until the person starts another sign-in or connect, or one already under way ends.
 */
export default function SignIn() {
  const router = useRouter()
  const { tokens } = useTheme()
  const { top, bottom } = useSafeAreaInsets()
  const styles = useMemo(() => stylesFor(tokens, { top, bottom }), [tokens, top, bottom])
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const syncConnected = useSyncAccountConnected()

  // The connect that finished is the newest result, so an earlier outcome does not sit beside it.
  const outcomeText =
    syncConnected || outcome === null || outcome === 'signed-in' ? null : OUTCOME_TEXT[outcome]
  useAnnounced(syncConnected ? SYNC_CONNECTED_TEXT : null)
  useAnnounced(outcomeText)

  const run = async (flow: () => Promise<Outcome>) => {
    clearSyncAccountConnected()
    setBusy(true)
    setOutcome(null)
    const result = await flow().catch((): Outcome => 'failed')
    // A slow sync account connect can land while the flow runs, and its line would hide this
    // newer outcome.
    clearSyncAccountConnected()
    setOutcome(result)
    setBusy(false)
  }
  const start = () => run(signIn)
  const connect = () =>
    run(async () => {
      const result = await connectChurch().catch(() => 'failed' as const)
      return result === 'failed' ? 'connect-failed' : result
    })
  const navigateClearingSyncLine = (href: Href) => {
    // The line only hides an earlier outcome, which would show again without it.
    if (syncConnected) setOutcome(null)
    clearSyncAccountConnected()
    router.navigate(href)
  }

  return (
    <View style={styles.frame}>
      <ScrollView contentContainerStyle={styles.screen}>
        <View style={styles.column}>
          <Text style={styles.title} accessibilityRole="header">
            Phon
          </Text>
          <Text style={styles.lead}>Your church team chat</Text>
          {syncConnected && <Text style={styles.outcome}>{SYNC_CONNECTED_TEXT}</Text>}
          <Button label="Sign in with Planning Center" busy={busy} onPress={start} />
          {outcomeText !== null && <Text style={styles.outcome}>{outcomeText}</Text>}
          <Button
            label="Sign in with an email code"
            variant="plain"
            disabled={busy}
            onPress={() => navigateClearingSyncLine('/email-sign-in')}
          />
          <View style={styles.setup}>
            <Text style={styles.setupNote}>
              Setting up Phon for your church, or does it need another admin? A Planning Center
              administrator starts here.
            </Text>
            <Button label="Connect your church" variant="plain" disabled={busy} onPress={connect} />
            <Button
              label="Connect your church's sync account"
              variant="plain"
              disabled={busy}
              onPress={() => navigateClearingSyncLine('/connect')}
            />
          </View>
        </View>
      </ScrollView>
    </View>
  )
}

/**
 * The screen scrolls, so at the largest text size the outcome, the setup note and the links are
 * never cut off; at the default size its column sits in the middle. The screen has no header, so
 * it keeps itself out of the status bar and the home indicator.
 */
function stylesFor(tokens: ThemeTokens, insets: VerticalInsets) {
  const padding = headerlessPadding(tokens.spacing.xl, insets)
  const outcome = {
    color: tokens.foreground,
    fontSize: tokens.type.subheadline,
    textAlign: 'center',
  } as const
  return StyleSheet.create({
    frame: { flex: 1, backgroundColor: tokens.background, ...padding.frame },
    screen: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', ...padding.content },
    column: { width: '100%', maxWidth: 400, gap: tokens.spacing.lg },
    title: {
      color: tokens.foreground,
      fontSize: tokens.type.largeTitle,
      fontWeight: '700',
      textAlign: 'center',
    },
    lead: {
      color: tokens.mutedForeground,
      fontSize: tokens.type.body,
      textAlign: 'center',
      marginBottom: tokens.spacing.lg,
    },
    outcome,
    setup: { gap: tokens.spacing.sm, marginTop: tokens.spacing.lg },
    setupNote: { ...outcome, color: tokens.mutedForeground },
  })
}
