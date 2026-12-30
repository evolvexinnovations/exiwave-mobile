import { useEffect, useState, useSyncExternalStore } from 'react'
import { View, Modal, Pressable, TextInput, AppState, ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { Txt, Button } from '../../ui/components'
import { useTheme, BRAND } from '../../ui/theme'
import { useR8T, r8Now } from '../../core/i18n/extra/round8more'
import { useR8Prefs, useLockedReveal } from './r8Prefs'
import { useUnlockPrompt, verifySecretCode, syncSecretFlag } from './secretCode'
import { lockOnColdStart, lockOnResume } from './appLockModel'
import { promptOnce, deviceCanAuthenticate, ownPromptActive } from '../../core/chatLock'
import { systemDialogActive } from './systemDialogs'
import { TwoStepRecheckGate } from './TwoStepRecheckGate'
import { useThisDeviceName } from '../settings/useThisDeviceName'
import * as ScreenCapture from 'expo-screen-capture'
import { ExiWake } from '../../../modules/exi-wake'

/** True once the persisted settings have loaded from storage. */
function useR8Hydrated(): boolean {
  return useSyncExternalStore(
    (cb) => useR8Prefs.persist.onFinishHydration(cb),
    () => useR8Prefs.persist.hasHydrated()
  )
}

async function unlockWithPhone(message: string): Promise<boolean> {
  return promptOnce('', true, message)
}

/**
 * App lock: covers the whole app on a cold start and when it returns from the background after the
 * chosen delay, until the phone's biometrics / screen lock confirm it's you. Rendered as its own Modal
 * so it sits above any screen-level modal that was open; incoming calls (presented later) still show
 * above it so they can be answered. Also forgets an opened Locked-chats folder when the app is left.
 */
export function AppLockGate() {
  const [lockUp, setLockUp] = useState(true)
  useThisDeviceName()
  return (
    <>
      <AppLockCover onShowingChange={setLockUp} />
      {/* Weekly two-step PIN check: after the app lock (never stacked on it). */}
      <TwoStepRecheckGate blocked={lockUp} />
    </>
  )
}

function AppLockCover({ onShowingChange }: { onShowingChange: (up: boolean) => void }) {
  const hydrated = useR8Hydrated()
  const mode = useR8Prefs((s) => s.appLock)
  useHiddenInRecents(hydrated && mode !== 'off')
  const [locked, setLocked] = useState<boolean | null>(null)
  // Cold start: decided once the setting has loaded (React's "adjust state while rendering" pattern).
  if (hydrated && locked === null) setLocked(lockOnColdStart(mode))

  useEffect(() => {
    let backgroundedAt: number | null = null
    const sub = AppState.addEventListener('change', (st) => {
      const now = Date.now()
      if (st === 'background') {
        // Our own biometric prompt, or a permission dialog / picker we opened (mic, camera, photos):
        // Android pauses the app for these, but the person never left ExiWave.
        if (ownPromptActive(now) || systemDialogActive(now)) return
        backgroundedAt = now
        useLockedReveal.getState().hide()
      } else if (st === 'active') {
        if (lockOnResume(useR8Prefs.getState().appLock, backgroundedAt, now)) setLocked(true)
        backgroundedAt = null
      }
    })
    return () => sub.remove()
  }, [])

  // Turning the lock off in Settings releases a cover that is up.
  const showing = locked === true && mode !== 'off'
  const up = !hydrated || locked === null || showing
  useEffect(() => { onShowingChange(up) }, [up, onShowingChange])
  if (!hydrated) return <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#0A0A17', zIndex: 3000, elevation: 30 }} />
  if (!showing) return null
  return <LockScreen onUnlocked={() => setLocked(false)} />
}

/**
 * 11 Dec (security test): with App lock on, the recent-apps view showed ExiWave's last screen (a settings page was
 * fully readable there). Android 13+: drop only that preview. Older Android: block screen capture app-wide while
 * the lock is on (FLAG_SECURE also blanks the recents preview) - the trade-off the lock itself asks for.
 */
function useHiddenInRecents(on: boolean) {
  useEffect(() => {
    if (!on || Platform.OS !== 'android') return
    if (ExiWake.setRecentsHidden(true)) return () => { ExiWake.setRecentsHidden(false) }
    void ScreenCapture.preventScreenCaptureAsync('applock').catch(() => {})
    return () => { void ScreenCapture.allowScreenCaptureAsync('applock').catch(() => {}) }
  }, [on])
}

function LockScreen({ onUnlocked }: { onUnlocked: () => void }) {
  const r8 = useR8T()
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  async function unlock() {
    if (busy) return
    setBusy(true)
    try {
      if (!(await deviceCanAuthenticate())) {
        // The phone no longer has any screen lock: app lock can't work, so turn it off rather than lock the person out.
        setNote(r8('r8.al.noLock'))
        useR8Prefs.getState().setAppLock('off')
        onUnlocked()
        return
      }
      if (await unlockWithPhone(r8Now('r8.al.prompt'))) onUnlocked()
    } finally { setBusy(false) }
  }

  // Ask straight away when the cover appears.
  useEffect(() => {
    const h = setTimeout(() => { void unlock() }, 250)
    return () => clearTimeout(h)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Modal visible animationType="none" presentationStyle="fullScreen" statusBarTranslucent onRequestClose={() => {}}>
      <LinearGradient colors={['#0B0B22', '#1A1142', '#0A0A17']} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18, padding: 32 }}>
        <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="lock-closed" size={40} color="#fff" />
        </View>
        <Txt size="xl" weight="800" color="#fff" style={{ textAlign: 'center' }}>{r8('r8.al.locked')}</Txt>
        {!!note && <Txt color="#CBD5E1" style={{ textAlign: 'center' }}>{note}</Txt>}
        <Pressable onPress={() => { void unlock() }} disabled={busy} accessibilityRole="button" accessibilityLabel={r8('r8.al.unlock')}
          style={({ pressed }) => [{ marginTop: 12, minWidth: 180, height: 52, borderRadius: 26, overflow: 'hidden' }, pressed && { opacity: 0.8 }]}>
          <LinearGradient colors={BRAND.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ flex: 1, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 }}>
            {busy ? <ActivityIndicator color="#fff" /> : <><Ionicons name="finger-print" size={20} color="#fff" /><Txt weight="800" color="#fff">{r8('r8.al.unlock')}</Txt></>}
          </LinearGradient>
        </Pressable>
      </LinearGradient>
    </Modal>
  )
}

/**
 * Answers `authenticateForChat` while a chat-lock secret code is set: type the code, or use the
 * phone's biometrics / screen lock instead.
 */
export function UnlockPromptHost() {
  const pending = useUnlockPrompt((s) => s.pending)
  useEffect(() => {
    useUnlockPrompt.setState({ hostMounted: true })
    void syncSecretFlag()
    return () => { useUnlockPrompt.getState().finish(false); useUnlockPrompt.setState({ hostMounted: false }) }
  }, [])
  if (!pending) return null
  return <UnlockSheet key={pending.id} name={pending.name} />
}

function UnlockSheet({ name }: { name: string }) {
  const t = useTheme()
  const r8 = useR8T()
  const [code, setCode] = useState('')
  const [wrong, setWrong] = useState(false)
  const [busy, setBusy] = useState(false)
  const finish = useUnlockPrompt((s) => s.finish)

  async function tryCode() {
    if (busy || !code) return
    setBusy(true)
    const ok = await verifySecretCode(code)
    setBusy(false)
    if (ok) { useLockedReveal.getState().reveal(Date.now()); finish(true) } else { setWrong(true); setCode('') }
  }
  async function tryPhone() {
    if (await unlockWithPhone(r8('r8.cl.unlockTitle', { name }))) finish(true)
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => finish(false)}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <View style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'center', padding: 24 }}>
          <View style={{ backgroundColor: t.colors.surface, borderRadius: 22, padding: 20, gap: 14, borderWidth: 1, borderColor: t.colors.border }}>
            <Ionicons name="lock-closed" size={28} color={t.colors.primary} />
            <Txt size="lg" weight="800">{r8('r8.cl.unlockTitle', { name })}</Txt>
            <TextInput value={code} onChangeText={(v) => { setCode(v); setWrong(false) }} placeholder={r8('r8.cl.code')} placeholderTextColor={t.colors.textFaint}
              secureTextEntry autoFocus autoCapitalize="none" autoCorrect={false} maxLength={80} onSubmitEditing={() => { void tryCode() }} returnKeyType="done"
              accessibilityLabel={r8('r8.cl.code')}
              style={{ height: 50, borderRadius: 14, borderWidth: 1, borderColor: wrong ? t.colors.danger : t.colors.border, color: t.colors.text, paddingHorizontal: 16, fontSize: t.font.md, backgroundColor: t.colors.surfaceAlt }} />
            {wrong && <Txt size="sm" color={t.colors.danger}>{r8('r8.cl.wrong')}</Txt>}
            <Button title={r8('r8.cl.unlock')} onPress={() => { void tryCode() }} loading={busy} disabled={!code} />
            <Pressable onPress={() => { void tryPhone() }} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 10 }, pressed && { opacity: 0.6 }]}>
              <Ionicons name="finger-print" size={18} color={t.colors.primary} />
              <Txt weight="700" color={t.colors.primary}>{r8('r8.cl.useBiometric')}</Txt>
            </Pressable>
            <Pressable onPress={() => finish(false)} accessibilityRole="button" style={{ alignSelf: 'center', paddingVertical: 6, paddingHorizontal: 16 }}>
              <Txt muted weight="600">{r8('r8.cl.cancel')}</Txt>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}
