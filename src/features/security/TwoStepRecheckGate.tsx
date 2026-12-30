import { useEffect, useRef, useState } from 'react'
import { View, Modal, Pressable, Alert, AppState, ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { Txt } from '../../ui/components'
import { PinInput } from '../../ui/PinInput'
import { useAuthStore } from '../../core/auth/authStore'
import { logout } from '../../core/auth/session'
import { useMe } from '../../hooks/useMe'
import { useRsetT } from '../../core/i18n/extra/r1116Settings'
import { useTwoStepRecheck, loadTwoStepRecords, syncTwoStepEnabled, checkTwoStepPin, recordFor } from './twoStepRecheck'
import { recheckDue, cooldownLeft, attemptsLeft, PIN_LENGTH } from './twoStepModel'

/**
 * Weekly two-step PIN check (WhatsApp). Decided when the app starts and every time it comes back to
 * the foreground: if two-step is on and 7 days have passed since the PIN was last entered correctly,
 * this full-screen prompt covers the app until the right PIN is entered. Wrong PINs are refused and
 * counted (a wait after several). `blocked` keeps it hidden while the app-lock cover is up, so the
 * two never stack; it appears as soon as the app is unlocked.
 */
export function TwoStepRecheckGate({ blocked }: { blocked: boolean }) {
  const userId = useAuthStore((s) => s.userId)
  const me = useMe()
  const loaded = useTwoStepRecheck((s) => s.loaded)
  const stored = useTwoStepRecheck((s) => (userId ? s.records[userId] : undefined))
  // "Now" is refreshed on every return to the foreground (and hourly), so the 7 days are re-checked then.
  const [now, setNow] = useState(() => Date.now())
  // Two-step on/off: from the profile when it has loaded, else what was last seen (offline cold start).
  const serverEnabled = me.data && me.data.id === userId ? !!me.data.twoStepEnabled : undefined
  const enabled = serverEnabled ?? stored?.enabled ?? false

  useEffect(() => { void loadTwoStepRecords() }, [])

  // Keep the record in step with the profile (also starts the 7 days for a PIN set before this version).
  useEffect(() => {
    if (!userId || !loaded || serverEnabled === undefined) return
    void syncTwoStepEnabled(userId, serverEnabled)
  }, [userId, loaded, serverEnabled])

  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') setNow(Date.now()) })
    const h = setInterval(() => setNow(Date.now()), 60 * 60_000)
    return () => { sub.remove(); clearInterval(h) }
  }, [])

  // Cold start: decided once the record has loaded; a correct PIN moves lastOkAt past "now" and closes it.
  const due = loaded && !!userId && !!stored && recheckDue(stored, enabled, now)
  if (!due || blocked) return null
  return <PinPrompt userId={userId!} />
}

function formatWait(ms: number): string {
  const s = Math.ceil(ms / 1000)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60), r = s % 60
  return r ? `${m}m ${r}s` : `${m}m`
}

function PinPrompt({ userId }: { userId: string }) {
  const rs = useRsetT()
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const record = useTwoStepRecheck((s) => s.records[userId])
  const wait = record ? cooldownLeft(record, now) : 0
  const submitting = useRef(false)

  // Tick while a wait is running so the countdown and the input unlock on time.
  useEffect(() => {
    if (wait <= 0) return
    const h = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(h)
  }, [wait])

  async function submit(v: string) {
    if (submitting.current || v.length < PIN_LENGTH) return
    submitting.current = true
    setBusy(true); setNote(null)
    try {
      const out = await checkTwoStepPin(userId, v)
      setNow(Date.now())
      if (out === 'ok') return // the record now says the PIN was just entered: the gate closes
      setPin('')
      const r = recordFor(userId)
      if (out === 'wrong') {
        const left = attemptsLeft(r)
        setNote(cooldownLeft(r, Date.now()) > 0 ? null : left > 0 ? rs('rset.gate.wrong', { n: left }) : rs('rset.gate.wrongNoCount'))
      } else if (out === 'offline') setNote(rs('rset.gate.offline'))
      else if (out === 'rateLimited') setNote(rs('rset.gate.rate'))
    } finally { submitting.current = false; setBusy(false) }
  }

  function onChange(v: string) {
    if (wait > 0 || busy) return
    setPin(v); setNote(null)
    if (v.length === PIN_LENGTH) void submit(v)
  }

  function forgot() {
    Alert.alert(rs('rset.gate.forgotTitle'), rs('rset.gate.forgotBody'), [
      { text: rs('rset.gate.cancel'), style: 'cancel' },
      { text: rs('rset.gate.signOut'), style: 'destructive', onPress: () => { void logout() } }
    ])
  }

  return (
    <Modal visible animationType="fade" presentationStyle="fullScreen" statusBarTranslucent onRequestClose={() => {}}>
      <LinearGradient colors={['#0B0B22', '#1A1142', '#0A0A17']} style={{ flex: 1 }}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1, justifyContent: 'center', padding: 28, gap: 18 }}>
          <View style={{ alignSelf: 'center', width: 80, height: 80, borderRadius: 40, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="key" size={36} color="#fff" />
          </View>
          <Txt size="xl" weight="800" color="#fff" style={{ textAlign: 'center' }}>{rs('rset.gate.title')}</Txt>
          <Txt color="#CBD5E1" style={{ textAlign: 'center' }}>{rs('rset.gate.body')}</Txt>
          <View style={{ marginTop: 8 }}>
            <PinInput value={pin} onChange={onChange} label={rs('rset.gate.title')} />
          </View>
          {busy && (
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' }}>
              <ActivityIndicator color="#fff" /><Txt color="#CBD5E1">{rs('rset.gate.checking')}</Txt>
            </View>
          )}
          {wait > 0 && <Txt color="#FCA5A5" style={{ textAlign: 'center' }}>{rs('rset.gate.wait', { time: formatWait(wait) })}</Txt>}
          {!!note && wait <= 0 && <Txt color="#FCA5A5" style={{ textAlign: 'center' }}>{note}</Txt>}
          <Pressable onPress={forgot} accessibilityRole="button" style={{ alignSelf: 'center', padding: 10 }}>
            <Txt weight="700" color="#C4B5FD">{rs('rset.gate.forgot')}</Txt>
          </Pressable>
        </KeyboardAvoidingView>
      </LinearGradient>
    </Modal>
  )
}
