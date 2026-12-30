import { useCallback, useEffect, useState } from 'react'
import { ExiPanelHost } from '../features/exi/panel/ExiPanelHost'
import { Alert, Share } from 'react-native'
import * as SplashScreen from 'expo-splash-screen'
import { startConnectivity } from '../core/network/connectivityStart'
import { realtime } from '../core/realtime/ws'
import { StatusBar } from 'expo-status-bar'
import { initInstallEpoch } from '../core/install/installEpoch'
import { offerClosedCallsSetup } from '../features/calls/closedCallsPrompt'
import { useEffectiveScheme } from '../ui/theme'
import { Stack, useRouter, useSegments } from 'expo-router'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClient } from '../core/query'
import { bootstrapSession } from '../core/auth/session'
import { useAuthStore } from '../core/auth/authStore'
import { AppServices } from '../core/AppServices'
import { CrashBoundary, installCrashHandler, markAppOnScreen, takePendingCrash } from '../core/crash'
import { parNow } from '../core/i18n/extra/parity'

installCrashHandler()
// Keep the ExiWave launch screen up until the session check finishes (no blank flash). Never longer than 6 s.
SplashScreen.preventAutoHideAsync().catch(() => {})
setTimeout(() => { SplashScreen.hideAsync().catch(() => {}) }, 6000)
import { CallOverlay } from '../features/calls/CallOverlay'
import { InviteToast } from '../features/games/roomUi'
import { AppLockGate, UnlockPromptHost } from '../features/security/SecurityHosts'
import { LinkGuardHost } from '../features/security/LinkGuard'
import { ProfilePhotoHost } from '../features/contacts/ProfilePhoto'
import { ExiDialogHost } from '../ui/ExiDialog'
import { OptionsAlertHost } from '../ui/OptionsAlert'
import { VoiceChatBar } from '../features/voicechat/VoiceChatBar'
import { Loader } from '../ui/components'
import { SwitchingOverlay } from '../features/accounts/SwitchingOverlay'
import { BrandIntro } from '../ui/MadeInIndia'
import '../core/http/client' // ensure the client + auth wiring load

/** The boundary wraps everything, including the root's own hooks, so no render error closes the app. */
export default function RootLayout() {
  return (
    <CrashBoundary>
      <Root />
    </CrashBoundary>
  )
}

/** If ExiWave closed unexpectedly last time, offer to share the report (no cable or computer needed). */
function offerCrashReport() {
  void takePendingCrash().then((text) => {
    if (!text) return
    Alert.alert(parNow('crash.title'), parNow('crash.body'), [
      { text: parNow('crash.later'), style: 'cancel' },
      { text: parNow('crash.share'), onPress: () => { void Share.share({ message: text }).catch(() => {}) } }
    ])
  }).catch(() => {})
}

/** How long the opening screen stays at least (it also waits for the saved session to open). */
const INTRO_MS = 2200

function Root() {
  const scheme = useEffectiveScheme()
  const status = useAuthStore((s) => s.status)
  const [booted, setBooted] = useState(false)
  // 4 Dec (owner): the opening screen (logo, name, Made in India, Made by Evolve X) shows at every launch for
  // at least INTRO_MS, and until the saved session has opened; then it fades into the app.
  const [introMin, setIntroMin] = useState(false)
  const [introGone, setIntroGone] = useState(false)
  const router = useRouter()
  const segments = useSegments() as string[]

  useEffect(() => {
    // The one connectivity manager starts first, so the offline notice can show during start-up too.
    startConnectivity(realtime)
    // 18 Dec: note a fresh install first (before anything is stored), then open the saved session.
    initInstallEpoch().finally(() => { bootstrapSession().catch(() => {}).finally(() => setBooted(true)) })
    // The system launch screen hands over to the opening screen straight away (same black background).
    SplashScreen.hideAsync().catch(() => {})
    const t = setTimeout(() => setIntroMin(true), INTRO_MS)
    return () => clearTimeout(t)
  }, [])

  const onIntroGone = useCallback(() => setIntroGone(true), [])

  useEffect(() => {
    if (!booted) return
    SplashScreen.hideAsync().catch(() => {})
    markAppOnScreen()
    const t = setTimeout(offerCrashReport, 1500)
    return () => clearTimeout(t)
  }, [booted])

  // 17 Dec (tester TC44): once, after sign-in, ask what calls need to ring with ExiWave closed.
  useEffect(() => {
    if (!booted || status !== 'signedIn') return
    const t = setTimeout(() => { void offerClosedCallsSetup() }, 8000)
    return () => clearTimeout(t)
  }, [booted, status])

  // Route between onboarding and the app as auth status changes.
  useEffect(() => {
    if (!booted) return
    const inOnboarding = segments[0] === 'onboarding'
    // The profile and "ready" steps come AFTER sign-in: a new account is already signed in there, and
    // bouncing it to the tabs skipped setting a name and photo.
    const postSignIn = inOnboarding && (segments[1] === 'profile' || segments[1] === 'ready')
    if (status === 'signedOut' && !inOnboarding) router.replace('/onboarding/welcome')
    else if (status === 'signedIn' && inOnboarding && !postSignIn) router.replace('/(tabs)')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, booted, segments[0], segments[1]])

  return (
    <QueryClientProvider client={queryClient}>
      <SafeAreaProvider>
        <StatusBar style={scheme === "dark" ? "light" : "dark"} />
        {!booted ? (
          <>
            {introGone && <Loader />}
          </>
        ) : (
          <>
            {status === 'signedIn' && <AppServices />}
            <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="onboarding" />
              <Stack.Screen name="chat/[id]" />
            </Stack>
            <SwitchingOverlay />
            {status === 'signedIn' && <VoiceChatBar />}
            {status === 'signedIn' && <ExiPanelHost />}
            {status === 'signedIn' && <CallOverlay />}
            {status === 'signedIn' && <InviteToast />}
            {/* 4 Dec: Link Guardian's warning (chat links, link previews, QR codes). */}
            <LinkGuardHost />
            {status === 'signedIn' && <ProfilePhotoHost />}
            <OptionsAlertHost />
            <ExiDialogHost />
            {status === 'signedIn' && <UnlockPromptHost />}
            {/* App lock last: it covers the app (incoming calls still show above it). */}
            {status === 'signedIn' && <AppLockGate />}
          </>
        )}
        {!introGone && <BrandIntro leaving={booted && introMin} onGone={onIntroGone} />}
      </SafeAreaProvider>
    </QueryClientProvider>
  )
}
