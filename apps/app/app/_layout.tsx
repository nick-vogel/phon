import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router'
import * as SplashScreen from 'expo-splash-screen'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useMemo, useState } from 'react'
import { AppState, Platform, StyleSheet, Text, View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { KeyboardProvider } from 'react-native-keyboard-controller'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { forgetImages } from '../src/api/images'
import { loadSession, useSession } from '../src/api/session'
import { showMentionBadge } from '../src/app-badge'
import { startCrashReporting } from '../src/crash-reporting'
import { dropEarlyChannels } from '../src/early-channels'
import { useOpenTappedPush } from '../src/open-tapped-push'
import { loadOversightNotice, useOversightNotice } from '../src/oversight-notice'
import { keepRegisteredForPush, setAppBadgeCount, subscribePushReceived } from '../src/push'
import { finishSignOuts } from '../src/sign-out'
import { loadAppearance, useAppearance } from '../src/theme/appearance'
import { headerOptions, navigationColours } from '../src/theme/header-options'
import { useTheme } from '../src/theme/use-theme'
import { useUpdateRequired } from '../src/update-required'
import { UpdateScreen } from '../src/update-screen'
import { loadUrgentSetup, useUrgentSetup } from '../src/urgent-setup'

startCrashReporting()

// The launch screen stays up until the layout below has something to show, so the app opens on it
// and never on a blank frame (phon#251).
void SplashScreen.preventAutoHideAsync()

export default function RootLayout() {
  const updateRequired = useUpdateRequired()
  const session = useSession()
  const signedIn = session.token !== null
  const notice = useOversightNotice()
  // Every channel waits behind the oversight notice until the server says the person has seen it.
  const sawNotice = signedIn && notice.loaded && notice.seen
  const needsNotice = signedIn && notice.loaded && !notice.seen
  // After the notice, the urgent setup screen shows once per device before the channels.
  const urgentSetup = useUrgentSetup()
  const ready = sawNotice && urgentSetup.loaded && urgentSetup.seen
  // A signed-out person on a signed-in screen goes to sign-in, at a start and at a sign-out. With
  // no `redirectTo`, Expo Router 58.0.31 sends them to the first open screen in its own sort order
  // of the routes (`sortRoutesWithInitial`), which puts the sync account screen first (phon#3). It sits on each group rather than on one outer `signedIn` group:
  // in 58.0.31 the innermost failing guard picks the redirect, though the docs say the outermost.
  // Signed in, the default stays, and opens the oversight notice or the urgent setup screen.
  const signedOutRedirect = signedIn ? undefined : '/sign-in'
  const appearance = useAppearance()
  const { mode, tokens } = useTheme()
  const navigationTheme = useMemo(
    () => ({
      ...(mode === 'dark' ? DarkTheme : DefaultTheme),
      dark: mode === 'dark',
      colors: navigationColours(tokens),
    }),
    [mode, tokens],
  )
  // Nothing shows until the stored session is read, so a signed-in member never sees sign-in flash,
  // nor until the server says whether they have seen the notice, so no channel flashes before it,
  // nor until the stored appearance is read, so a member who chose Dark never sees a light frame.
  // The launch screen covers the wait, and every one of these loads settles on failure too, the
  // notice's within its own time limit (phon#98). The update screen waits only for the appearance
  // it is drawn in.
  const launching =
    !appearance.loaded ||
    (!updateRequired &&
      (!session.loaded || (signedIn && !notice.loaded) || (sawNotice && !urgentSetup.loaded)))

  useEffect(() => {
    void loadSession()
    loadUrgentSetup()
    loadAppearance()
  }, [])

  // A sign-out the server never answered is finished at the next start, or as the app comes back.
  useEffect(() => {
    void finishSignOuts()
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') void finishSignOuts()
    })
    return () => foreground.remove()
  }, [])

  // False until the launch screen gives way, so a session found by then is the stored one.
  const [launched, setLaunched] = useState(false)
  useEffect(() => {
    if (session.token !== null) loadOversightNotice({ atStart: !launched })
  }, [session.token, launched])

  // A push can bring news that the channel list asked for at the start does not hold.
  useEffect(() => subscribePushReceived(dropEarlyChannels), [])

  // Once per session: this device alerts the person signed in, and follows a new push token.
  useEffect(() => {
    if (session.token === null) return
    return keepRegisteredForPush()
  }, [session.token])

  // A tapped notification waits behind every screen that comes before the channels.
  useOpenTappedPush({
    ready: ready && !updateRequired,
    signedOut: session.loaded && session.token === null,
  })

  // Signed out, there are no mentions to count, so the last member's number leaves the app icon,
  // and their photos leave the phone: when the session ends, whoever ended it, and at a signed-out
  // start. Nothing waits for either.
  useEffect(() => {
    if (session.loaded && session.token === null) {
      forgetImages()
      void showMentionBadge([], setAppBadgeCount, Platform.OS)
    }
  }, [session.loaded, session.token])

  // A sign-in waits for the notice again, with the launch screen long gone.
  useEffect(() => {
    if (launching) return
    setLaunched(true)
    SplashScreen.hide()
  }, [launching])

  if (launching) return launched ? <Waiting /> : null

  if (updateRequired) {
    return (
      <SafeAreaProvider>
        <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
        <UpdateScreen />
      </SafeAreaProvider>
    )
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <KeyboardProvider>
          {/* The status bar follows the resolved mode, so it matches the header under a stored choice. */}
          <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
          {/* The channel list is the stack's root and every other screen pushes onto it. */}
          <ThemeProvider value={navigationTheme}>
            <Stack screenOptions={headerOptions(mode, tokens)}>
              <Stack.Protected guard={ready} redirectTo={signedOutRedirect}>
                <Stack.Screen name="index" options={{ title: 'Channels' }} />
                <Stack.Screen name="settings" options={{ title: 'Settings' }} />
                <Stack.Screen name="channels/[channelId]" options={{ title: '' }} />
                <Stack.Screen name="new-channel" options={{ title: 'New channel' }} />
                <Stack.Screen name="roles" options={{ title: 'Roles' }} />
                <Stack.Screen name="group-sync" options={{ title: 'Group sync' }} />
                <Stack.Screen name="oversight" options={{ title: 'Oversight log' }} />
                <Stack.Screen name="reports" options={{ title: 'Reports' }} />
                <Stack.Screen name="channel-alerts" options={{ title: 'Alerts' }} />
                <Stack.Screen name="quiet-hours" options={{ title: 'Quiet hours' }} />
                <Stack.Screen name="birthdate" options={{ title: 'Birthdate' }} />
                <Stack.Screen name="birthdate-requests" options={{ title: 'Birthdate requests' }} />
                <Stack.Screen name="missing-birthdates" options={{ title: 'No birthdate' }} />
              </Stack.Protected>
              {/* Past the notice: shown first until this device has seen it, then from Settings. */}
              <Stack.Protected guard={sawNotice} redirectTo={signedOutRedirect}>
                <Stack.Screen name="urgent-setup" options={{ title: 'Urgent alerts setup' }} />
              </Stack.Protected>
              <Stack.Protected guard={needsNotice} redirectTo={signedOutRedirect}>
                <Stack.Screen
                  name="oversight-notice"
                  options={{ title: 'Before you start', headerShown: false }}
                />
              </Stack.Protected>
              {/* Sign-in pushes the email code sign-in and the sync connect, so Back returns to it. */}
              <Stack.Protected guard={!signedIn}>
                <Stack.Screen name="sign-in" options={{ title: 'Sign in', headerShown: false }} />
                <Stack.Screen
                  name="email-sign-in"
                  options={{ title: 'Sign in with an email code' }}
                />
                <Stack.Screen name="connect" options={{ title: 'Connect the sync account' }} />
              </Stack.Protected>
            </Stack>
          </ThemeProvider>
        </KeyboardProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  )
}

/** What a sign-in after launch shows until its first screen: the channel list's own loading line. */
function Waiting() {
  const { mode, tokens } = useTheme()
  return (
    <View style={[styles.waiting, { backgroundColor: tokens.background }]}>
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
      <Text style={{ color: tokens.mutedForeground, fontSize: tokens.type.body }}>
        Loading channels
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  waiting: { flex: 1, alignItems: 'center', justifyContent: 'center' },
})
