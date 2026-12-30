import { useEffect, useState } from 'react'
import { useSec1228T } from '../../core/i18n/extra/sec1228'
import { View, ScrollView, Pressable, Switch, Modal } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Screen, Txt, Header, Card, Field } from '../../ui/components'
import { useLkT } from '../../core/i18n/extra/look1221'
import { useTheme, FEATURE } from '../../ui/theme'
import { PinInput } from '../../ui/PinInput'
import { useMe } from '../../hooks/useMe'
import { twoStepApi } from '../../modules/parity'
import { errorMessage } from '../../shared/errors'
import { useParT } from '../../core/i18n/extra/parity'
import { useRsetT } from '../../core/i18n/extra/r1116Settings'
import { useT, useLocale } from '../../core/i18n'
import { useAuthStore } from '../../core/auth/authStore'
import { setupStart, setupEnter, nextCheckAt, cooldownLeft, PIN_LENGTH, type SetupState } from '../../features/security/twoStepModel'
import { useU1222T } from '../../core/i18n/extra/ui1222'
import { twoStepTitleKey, resendLeft, clockNow, type TwoStepMode } from '../../features/security/twoStepScreens'
import { markPinVerified, clearTwoStepLocal, checkTwoStepPin, useTwoStepRecheck, loadTwoStepRecords, recordFor } from '../../features/security/twoStepRecheck'

type Mode = TwoStepMode
type Sent = { maskedNumber: string; codeLength: number; delivered: boolean; resendAfterSeconds?: number; at: number; via: 'sms' | 'email' }

/**
 * Settings → Account → Two-step verification (WhatsApp): turn on (create → confirm), change, test or
 * turn off the PIN. Setting it (or a correct check) restarts the weekly reminder's 7 days.
 */
export default function TwoStepSettings() {
  const t = useTheme()
  const par = useParT()
  const rs = useRsetT()
  const tr = useT()
  const locale = useLocale()
  const router = useRouter()
  const qc = useQueryClient()
  const me = useMe()
  const userId = useAuthStore((s) => s.userId)
  const on = !!me.data?.twoStepEnabled
  const [mode, setMode] = useState<Mode>('idle')
  const [setup, setSetup] = useState<SetupState>(setupStart())
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  const lk = useLkT()
  const u = useU1222T()
  // 22 Dec (owner mockup): the "Turn off?" window, and a clock for "Resend OTP in 00:27".
  const [askOff, setAskOff] = useState(false)
  const [now, setNow] = useState(clockNow)
  // 21 Dec (tester rows 21-23): turning off needs the PIN; "Forgot PIN?" texts a code to the registered number.
  const [sent, setSent] = useState<Sent | null>(null)
  const [code, setCode] = useState('')
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null)
  // 22 Dec (owner, decision 3 = B): the recovery email — add / change / remove, and Forgot PIN by email.
  const emailQ = useQuery({ queryKey: ['twoStep', 'email'], queryFn: twoStepApi.email, enabled: on, staleTime: 60_000 })
  const recEmail = emailQ.data?.email ?? null
  const [emailInput, setEmailInput] = useState('')
  const [emailSent, setEmailSent] = useState<{ masked: string; codeLength: number; resendAfterSeconds: number; at: number } | null>(null)
  const record = useTwoStepRecheck((s) => (userId ? s.records[userId] : undefined))
  useEffect(() => { void loadTwoStepRecords() }, [])
  useEffect(() => {
    if (mode !== 'otp' && mode !== 'emailCode') return
    const id = setInterval(() => setNow(clockNow()), 1000)
    return () => clearInterval(id)
  }, [mode])

  // 29 Dec (tester row 37): Change PIN first asks for the CURRENT PIN (with "Forgot PIN?" → code by SMS / email).
  const [changing, setChanging] = useState(false)
  const s28 = useSec1228T()
  const reset = () => { setMode('idle'); setSetup(setupStart()); setPin(''); setSent(null); setCode(''); setRecoveryCode(null); setChanging(false) }
  function startChange() { setNote(null); setPin(''); setChanging(true); setMode('check') }
  function startSetup() { setNote(null); setSetup(setupStart()); setPin(''); setMode('setup') }

  async function onPin(v: string) {
    if (busy) return
    setPin(v)
    if (v.length < PIN_LENGTH) return
    if (mode === 'setup') {
      const r = setupEnter(setup, v)
      setSetup(r.state)
      setPin('')
      if (r.state.error) setNote({ ok: false, text: rs(r.state.step === 'create' ? 'rset.2sv.mismatchRestart' : 'rset.2sv.mismatch') })
      else setNote(null)
      if (!r.save) return
      setBusy(true)
      try {
        // After "Forgot PIN?" the new PIN is set with the texted code (no old PIN needed).
        if (recoveryCode) await twoStepApi.recover(recoveryCode, r.save)
        else await twoStepApi.set(r.save)
        await markPinVerified(userId, r.save)
        await qc.invalidateQueries({ queryKey: ['me'] })
        setNote({ ok: true, text: recoveryCode ? lk('lk.2sv.pinReset') : par('par.2sv.enabled') })
        reset()
      } catch (e) {
        setNote({ ok: false, text: errorMessage(e) })
        setSetup(setupStart())
        // a wrong / expired code: back to the code step
        if (recoveryCode) { setRecoveryCode(null); setMode('recover') }
      } finally { setBusy(false) }
      return
    }
    if (mode === 'off') return // turned off with the Verify button (22 Dec mockup)
    if (mode === 'check' && userId) {
      setBusy(true)
      try {
        const out = await checkTwoStepPin(userId, v)
        setPin('')
        if (out === 'ok' && changing) { setChanging(false); startSetup(); return } // the right PIN: now the new one
        if (out === 'ok') { setNote({ ok: true, text: rs('rset.2sv.checkOk') }); reset(); return }
        const wait = cooldownLeft(recordFor(userId), Date.now())
        setNote({ ok: false, text: out === 'offline' ? rs('rset.gate.offline') : out === 'rateLimited' ? rs('rset.gate.rate')
          : wait > 0 || out === 'cooldown' ? rs('rset.gate.wait', { time: `${Math.max(1, Math.ceil(wait / 1000))}s` }) : par('par.2sv.reminderBad') })
      } finally { setBusy(false) }
    }
  }
  /** Row 23 / 22 Dec mockup: what turning it off means (Cancel / Turn off, and Forgot PIN?). Row 21: Turn off asks for the PIN. */
  function turnOff() { setAskOff(true) }
  function confirmOff() { setAskOff(false); setNote(null); setPin(''); setMode('off') }
  /** Turn off with the PIN (Verify). */
  async function offWithPin() {
    if (busy || pin.length < PIN_LENGTH) return
    setBusy(true); setNote(null)
    try {
      await twoStepApi.disable(pin)
      await clearTwoStepLocal(userId)
      await qc.invalidateQueries({ queryKey: ['me'] })
      setPin(''); setMode('done')
    } catch (e) { setPin(''); setNote({ ok: false, text: errorMessage(e) }) } finally { setBusy(false) }
  }
  /** Row 22: Forgot PIN? — show the registered number, text a code to it. */
  function startRecover() { setAskOff(false); setNote(null); setSent(null); setCode(''); setMode('recover') }
  async function sendCode(via: 'sms' | 'email' = 'sms') {
    setBusy(true); setNote(null)
    try {
      const r = via === 'email'
        ? await twoStepApi.recoverEmailRequest().then((x) => ({ ...x, maskedNumber: x.maskedEmail }))
        : await twoStepApi.recoverRequest()
      setSent({ ...r, at: clockNow(), via }); setNow(clockNow()); setCode('')
      if (!r.delivered) setNote({ ok: false, text: lk('lk.2sv.notDelivered') })
      setMode('otp')
    } catch (e) { setNote({ ok: false, text: errorMessage(e) }) } finally { setBusy(false) }
  }
  async function recoverOff() {
    setBusy(true); setNote(null)
    try {
      await twoStepApi.recover(code.trim())
      await clearTwoStepLocal(userId)
      await qc.invalidateQueries({ queryKey: ['me'] })
      setSent(null); setCode(''); setMode('done')
    } catch (e) { setNote({ ok: false, text: errorMessage(e) }) } finally { setBusy(false) }
  }
  /** Recovery email: add / change (a code is emailed to the new address), or remove. */
  function startEmail() { setNote(null); setEmailInput(recEmail ?? ''); setEmailSent(null); setCode(''); setMode('email') }
  async function requestEmailCode() {
    if (busy || !emailLooksValid(emailInput)) return
    setBusy(true); setNote(null)
    try {
      const r = await twoStepApi.requestEmail(emailInput.trim())
      setEmailSent({ masked: r.maskedEmail, codeLength: r.codeLength, resendAfterSeconds: r.resendAfterSeconds, at: clockNow() }); setNow(clockNow()); setCode('')
      setMode('emailCode')
    } catch (e) { setNote({ ok: false, text: errorMessage(e) }) } finally { setBusy(false) }
  }
  async function verifyEmailCode() {
    if (busy) return
    setBusy(true); setNote(null)
    try {
      await twoStepApi.verifyEmail(code.trim())
      await qc.invalidateQueries({ queryKey: ['twoStep', 'email'] })
      setCode(''); setEmailSent(null); setMode('idle')
      setNote({ ok: true, text: u('u22.2sv.emailSaved') })
    } catch (e) { setNote({ ok: false, text: errorMessage(e) }) } finally { setBusy(false) }
  }
  async function removeEmail() {
    if (busy) return
    setBusy(true); setNote(null)
    try {
      await twoStepApi.removeEmail()
      await qc.invalidateQueries({ queryKey: ['twoStep', 'email'] })
      setMode('idle'); setNote({ ok: true, text: u('u22.2sv.emailRemoved') })
    } catch (e) { setNote({ ok: false, text: errorMessage(e) }) } finally { setBusy(false) }
  }
  function recoverNewPin() { setRecoveryCode(code.trim()); setNote(null); setSetup(setupStart()); setPin(''); setMode('setup') }
  const codeOk = /^\d{4,8}$/.test(code.trim()) && (!sent || code.trim().length === sent.codeLength)
  const masked = sent?.maskedNumber ?? maskLocal(me.data?.phoneNumber)

  const next = record ? nextCheckAt(record, on) : null
  const nextLabel = next ? new Date(next).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' }) : null
  const confirming = mode === 'setup' && setup.step === 'confirm'

  const wait = resendLeft(sent, now)
  const back = () => {
    if (mode === 'idle' || mode === 'done') { if (mode === 'done') reset(); else router.back(); return }
    if (mode === 'otp') { setMode('recover'); return }
    if (mode === 'emailCode') { setMode('email'); return }
    reset()
  }
  const iconCircle = (name: keyof typeof Ionicons.glyphMap, color: string, bg: string, size = 72) => (
    <View style={{ width: size + 16, height: size + 16, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={name} size={size * 0.46} color={color} />
      </View>
    </View>
  )
  const primary = (title: string, onPress: () => void, disabled?: boolean) => (
    <Pressable onPress={onPress} disabled={disabled || busy} accessibilityRole="button" accessibilityState={{ disabled: !!disabled || busy }}
      style={({ pressed }) => [{ borderRadius: 28, overflow: 'hidden', opacity: disabled ? 0.5 : pressed ? 0.85 : 1 }]}>
      <LinearGradient colors={t.colors.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ height: 54, alignItems: 'center', justifyContent: 'center' }}>
        <Txt weight="800" size="lg" color="#fff">{busy ? rs('rset.gate.checking') : title}</Txt>
      </LinearGradient>
    </Pressable>
  )
  const row = (icon: keyof typeof Ionicons.glyphMap, title: string, onPress: () => void, danger?: boolean, sub?: string) => (
    <Pressable key={title} onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, height: 58, borderRadius: 16, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border }, pressed && { opacity: 0.8 }]}>
      <Ionicons name={icon} size={22} color={danger ? t.colors.danger : t.colors.text} />
      <View style={{ flex: 1 }}>
        <Txt weight="600" color={danger ? t.colors.danger : undefined}>{title}</Txt>
        {!!sub && <Txt size="xs" muted numberOfLines={1}>{sub}</Txt>}
      </View>
      <Ionicons name="chevron-forward" size={20} color={t.colors.textFaint} />
    </Pressable>
  )
  const noteView = note && <Txt size="sm" color={note.ok ? FEATURE.calls : t.colors.danger} style={{ textAlign: 'center' }}>{note.text}</Txt>

  return (
    <Screen>
      <Header title={u(twoStepTitleKey(mode))} onBack={back} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.lg, flexGrow: 1 }} keyboardShouldPersistTaps="handled">
        {mode === 'done' ? (
          // 22 Dec mockup: the success screen.
          <View style={{ flex: 1, alignItems: 'center', gap: 14, paddingTop: 40 }}>
            {iconCircle('checkmark', '#fff', '#22C55E', 84)}
            <Txt weight="800" size="xl" style={{ textAlign: 'center' }} accessibilityRole="header">{u('u22.2sv.doneTitle')}</Txt>
            <Txt muted style={{ textAlign: 'center' }}>{u('u22.2sv.doneBody')}</Txt>
            <View style={{ alignSelf: 'stretch', marginTop: 20 }}>{primary(u('u22.done'), reset)}</View>
          </View>
        ) : mode === 'recover' ? (
          <View style={{ gap: 18, alignItems: 'center', paddingTop: 12 }}>
            {iconCircle('phone-portrait-outline', t.colors.primary, t.colors.accentSoft, 92)}
            <Txt weight="800" size="xl" accessibilityRole="header">{lk('lk.2sv.recTitle')}</Txt>
            <Txt muted style={{ textAlign: 'center' }}>{u('u22.2sv.recBody')}</Txt>
            {/* The code only ever goes to the number registered on this account (shown masked). */}
            <View style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 12, height: 56, paddingHorizontal: 16, borderRadius: 16, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.glassBorder }}>
              <Ionicons name="call-outline" size={20} color={t.colors.textMuted} />
              <Txt weight="700" size="lg" style={{ letterSpacing: 1, flex: 1 }}>{masked}</Txt>
              <Ionicons name="lock-closed" size={16} color={t.colors.textFaint} />
            </View>
            <Txt size="xs" faint style={{ textAlign: 'center' }}>{u('u22.2sv.registered')}</Txt>
            {noteView}
            <View style={{ alignSelf: 'stretch' }}>{primary(u('u22.2sv.sendOtp'), () => void sendCode('sms'))}</View>
            {!!recEmail && (
              <Pressable onPress={() => void sendCode('email')} disabled={busy} accessibilityRole="button"
                style={({ pressed }) => [{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 52, borderRadius: 26, borderWidth: 1.5, borderColor: t.colors.primary }, pressed && { opacity: 0.8 }]}>
                <Ionicons name="mail-outline" size={18} color={t.colors.primary} />
                <Txt weight="700" color={t.colors.primary} numberOfLines={1}>{u('u22.2sv.sendEmail', { email: recEmail })}</Txt>
              </Pressable>
            )}
          </View>
        ) : mode === 'email' ? (
          <View style={{ gap: 16, paddingTop: 12 }}>
            <View style={{ alignItems: 'center', gap: 10 }}>
              {iconCircle('mail-outline', t.colors.primary, t.colors.accentSoft, 84)}
              <Txt weight="800" size="xl" accessibilityRole="header" style={{ textAlign: 'center' }}>{u(recEmail ? 'u22.2sv.changeEmail' : 'u22.2sv.addEmail')}</Txt>
              <Txt muted style={{ textAlign: 'center' }}>{u('u22.2sv.emailWhy')}</Txt>
            </View>
            <Field label={u('u22.2sv.emailLabel')} value={emailInput} onChangeText={(v) => { setEmailInput(v); setNote(null) }} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" placeholder="name@example.com" returnKeyType="send" onSubmitEditing={() => void requestEmailCode()} />
            {noteView}
            {primary(u('u22.2sv.sendCode'), () => void requestEmailCode(), !emailLooksValid(emailInput) || emailInput.trim().toLowerCase() === recEmail)}
            {!!recEmail && (
              <Pressable onPress={() => void removeEmail()} disabled={busy} accessibilityRole="button" style={{ alignSelf: 'center', padding: 10 }}>
                <Txt weight="700" color={t.colors.danger}>{u('u22.2sv.removeEmail')}</Txt>
              </Pressable>
            )}
          </View>
        ) : mode === 'emailCode' && emailSent ? (
          <View style={{ gap: 18, paddingTop: 12 }}>
            <Txt muted style={{ textAlign: 'center' }}>{u('u22.2sv.emailCodeSent', { n: emailSent.codeLength })}</Txt>
            <Txt weight="800" size="lg" style={{ textAlign: 'center' }}>{emailSent.masked}</Txt>
            <PinInput value={code} onChange={(v) => setCode(v.replace(/\D/g, ''))} length={emailSent.codeLength} reveal label={lk('lk.2sv.code')} />
            {(() => {
              const w = resendLeft(emailSent, now)
              return w > 0
                ? <Txt weight="600" color={t.colors.primary} style={{ textAlign: 'center' }}>{u('u22.2sv.resendCodeIn', { time: `00:${String(w).padStart(2, '0')}` })}</Txt>
                : <Pressable onPress={() => void requestEmailCode()} disabled={busy} accessibilityRole="button" style={{ alignSelf: 'center', padding: 6 }}><Txt weight="700" color={t.colors.primary}>{u('u22.2sv.resendCode')}</Txt></Pressable>
            })()}
            {noteView}
            {primary(u('u22.2sv.verify'), () => void verifyEmailCode(), code.trim().length !== emailSent.codeLength)}
          </View>
        ) : mode === 'otp' && sent ? (
          <View style={{ gap: 18, paddingTop: 12 }}>
            <Txt muted style={{ textAlign: 'center' }}>{u('u22.2sv.otpSent', { n: sent.codeLength || 6 })}</Txt>
            <Txt weight="800" size="lg" style={{ textAlign: 'center', letterSpacing: 1 }}>{sent.maskedNumber}</Txt>
            <PinInput value={code} onChange={(v) => setCode(v.replace(/\D/g, ''))} length={sent.codeLength || 6} reveal label={lk('lk.2sv.code')} />
            {wait > 0
              ? <Txt weight="600" color={t.colors.primary} style={{ textAlign: 'center' }}>{u('u22.2sv.resendIn', { time: `00:${String(wait).padStart(2, '0')}` })}</Txt>
              : <Pressable onPress={() => void sendCode(sent.via)} disabled={busy} accessibilityRole="button" style={{ alignSelf: 'center', padding: 6 }}><Txt weight="700" color={t.colors.primary}>{u('u22.2sv.resend')}</Txt></Pressable>}
            {noteView}
            {/* 29 Dec (row 37): from Change PIN → Forgot PIN?, the code leads straight to a new PIN (two-step stays on). */}
            {primary(u('u22.2sv.verify'), () => (changing ? recoverNewPin() : void recoverOff()), !codeOk)}
            {/* Keeping two-step on with a new PIN is still possible from here. */}
            {!changing && <Pressable onPress={recoverNewPin} disabled={!codeOk || busy} accessibilityRole="button" style={{ alignSelf: 'center', padding: 8, opacity: codeOk ? 1 : 0.5 }}>
              <Txt weight="700" color={t.colors.textMuted}>{u('u22.2sv.newPinInstead')}</Txt>
            </Pressable>}
          </View>
        ) : mode === 'off' ? (
          <View style={{ flex: 1, gap: 16, alignItems: 'center', paddingTop: 12 }}>
            {iconCircle('lock-closed-outline', '#fff', t.colors.primary, 64)}
            <Txt weight="800" size="xl" accessibilityRole="header">{par('par.2sv.enterPin')}</Txt>
            <Txt muted style={{ textAlign: 'center' }}>{u('u22.2sv.offHint')}</Txt>
            <View style={{ alignSelf: 'stretch' }}><PinInput value={pin} onChange={setPin} label={par('par.2sv.enterPin')} /></View>
            {noteView}
            {/* 30 Dec (owner): Verify sits right under the PIN - at the bottom of the screen the keyboard covered it. */}
            <View style={{ alignSelf: 'stretch', gap: 6 }}>
              {primary(u('u22.2sv.verify'), () => void offWithPin(), pin.length < PIN_LENGTH)}
              <Pressable onPress={startRecover} accessibilityRole="button" style={{ alignSelf: 'center', padding: 6 }}>
                <Txt weight="700" color={t.colors.primary}>{lk('lk.2sv.forgot')}</Txt>
              </Pressable>
              <Pressable onPress={reset} accessibilityRole="button" style={{ alignSelf: 'center', padding: 10 }}><Txt weight="700">{tr('common.cancel')}</Txt></Pressable>
            </View>
          </View>
        ) : mode !== 'idle' ? (
          <Card style={{ gap: 14 }}>
            {noteView}
            {mode === 'setup' && <Txt size="xs" muted weight="700">{rs(confirming ? 'rset.2sv.step2' : 'rset.2sv.step1').toUpperCase()}</Txt>}
            <Txt weight="700">{mode === 'check' ? (changing ? s28('tsv.current') : par('par.2sv.enterPin')) : confirming ? par('par.2sv.confirm') : par('par.2sv.create')}</Txt>
            {mode === 'check' && changing && <Txt size="sm" muted>{s28('tsv.currentHint')}</Txt>}
            {mode === 'setup' && <Txt size="sm" muted>{rs(confirming ? 'rset.2sv.confirmHint' : 'rset.2sv.createHint')}</Txt>}
            {/* One input for both steps (not remounted), so the keyboard stays up for the confirmation. */}
            <PinInput value={pin} onChange={(v) => { void onPin(v) }} label={confirming ? par('par.2sv.confirm') : par('par.2sv.enterPin')} />
            {busy && <Txt size="sm" muted>{rs('rset.gate.checking')}</Txt>}
            {mode === 'check' && !busy && (
              <Pressable onPress={startRecover} accessibilityRole="button" style={{ alignSelf: 'flex-start', paddingVertical: 6 }}>
                <Txt weight="700" color={t.colors.primary}>{lk('lk.2sv.forgot')}</Txt>
              </Pressable>
            )}
            {confirming && !busy && (
              <Pressable onPress={startSetup} accessibilityRole="button" style={{ alignSelf: 'flex-start', paddingVertical: 6 }}>
                <Txt weight="700" color={t.colors.primary}>{rs('rset.2sv.startOver')}</Txt>
              </Pressable>
            )}
          </Card>
        ) : (
          // 22 Dec (owner mockup): shield, intro, the on/off switch, then Change PIN / Check PIN / Turn off.
          <View style={{ gap: 14 }}>
            <View style={{ alignItems: 'center', gap: 8 }}>
              {iconCircle('lock-closed', '#fff', t.colors.primary, 84)}
              <Txt weight="800" size="xl" accessibilityRole="header">{u('u22.2sv.title')}</Txt>
              <Txt muted size="sm" style={{ textAlign: 'center' }}>{par('par.2sv.intro')}</Txt>
            </View>
            {noteView}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, height: 60, borderRadius: 16, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border }}>
              <Txt weight="600" style={{ flex: 1 }}>{u('u22.2sv.enable')}</Txt>
              <Switch value={on} onValueChange={(v) => (v ? startSetup() : turnOff())} trackColor={{ true: t.colors.primary }} accessibilityLabel={u('u22.2sv.enable')} />
            </View>
            {on && <>
              {row('key-outline', par('par.2sv.change'), startChange)}
              {/* 22 Dec (owner mockup + decision 3 = B): the recovery email. */}
              {row('mail-outline', u(recEmail ? 'u22.2sv.changeEmail' : 'u22.2sv.addEmail'), startEmail, false, recEmail ?? u('u22.2sv.noEmail'))}
              {row('shield-checkmark-outline', par('par.2sv.reminder'), () => { setNote(null); setPin(''); setMode('check') })}
              {row('lock-open-outline', u('u22.2sv.turnOffRow'), turnOff, true)}
              {nextLabel && <Txt size="xs" muted style={{ textAlign: 'center' }}>{rs('rset.2sv.nextCheck', { date: nextLabel })}</Txt>}
            </>}
          </View>
        )}
      </ScrollView>
      <TurnOffDialog visible={askOff} onCancel={() => setAskOff(false)} onTurnOff={confirmOff} onForgot={startRecover} />
    </Screen>
  )
}

/** 22 Dec (owner mockup): "Turn off Two-Step Verification?" — what it means, Cancel / Turn off, and Forgot PIN?. */
function TurnOffDialog({ visible, onCancel, onTurnOff, onForgot }: { visible: boolean; onCancel: () => void; onTurnOff: () => void; onForgot: () => void }) {
  const t = useTheme()
  const u = useU1222T()
  const lk = useLkT()
  const tr = useT()
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <Pressable onPress={onCancel} accessibilityLabel={tr('common.cancel')} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'center', padding: 22 }}>
        <Pressable onPress={() => {}} accessibilityViewIsModal style={{ borderRadius: 26, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.glassBorder, padding: 22, gap: 14, alignItems: 'center' }}>
          <Pressable onPress={onCancel} accessibilityRole="button" accessibilityLabel={tr('common.cancel')} hitSlop={10} style={{ position: 'absolute', right: 14, top: 14 }}>
            <Ionicons name="close" size={24} color={t.colors.text} />
          </Pressable>
          <View style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: 'rgba(244,63,94,0.18)', alignItems: 'center', justifyContent: 'center', marginTop: 6 }}>
            <Ionicons name="trash-outline" size={34} color="#FB7185" />
          </View>
          <Txt weight="800" size="lg" style={{ textAlign: 'center' }} accessibilityRole="header">{lk('lk.2sv.offTitle')}</Txt>
          <Txt muted style={{ textAlign: 'center' }}>{u('u22.2sv.offBody')}</Txt>
          <View style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, backgroundColor: t.colors.accentSoft, borderWidth: 1, borderColor: t.colors.glassBorder }}>
            <Ionicons name="shield-outline" size={22} color="#F0ABFC" />
            <Txt size="sm" style={{ flex: 1 }}>{u('u22.2sv.dataSafe')}</Txt>
          </View>
          <View style={{ alignSelf: 'stretch', flexDirection: 'row', gap: 12 }}>
            <Pressable onPress={onCancel} accessibilityRole="button" style={({ pressed }) => [{ flex: 1, height: 52, borderRadius: 26, borderWidth: 1.5, borderColor: t.colors.primary, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.8 }]}>
              <Txt weight="700" color={t.colors.primary}>{tr('common.cancel')}</Txt>
            </Pressable>
            <Pressable onPress={onTurnOff} accessibilityRole="button" style={({ pressed }) => [{ flex: 1, height: 52, borderRadius: 26, backgroundColor: '#FF2D78', alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.85 }]}>
              <Txt weight="800" color="#fff">{u('u22.2sv.turnOff')}</Txt>
            </Pressable>
          </View>
          <Pressable onPress={onForgot} accessibilityRole="button" style={{ paddingVertical: 4 }}>
            <Txt size="sm" style={{ textAlign: 'center' }}><Txt size="sm" weight="800" color={t.colors.primary}>{lk('lk.2sv.forgot')}</Txt> {u('u22.2sv.forgotLine')}</Txt>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

/** Shown before the code is sent (the server's masked number replaces it): "+91••••••3210". */
/** A light check before asking the server (it checks properly). */
function emailLooksValid(e: string): boolean {
  return /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(e.trim())
}

function maskLocal(n: string | null | undefined): string {
  if (!n || n.length < 7) return '••••'
  return n.slice(0, 3) + '•'.repeat(n.length - 7) + n.slice(-4)
}
