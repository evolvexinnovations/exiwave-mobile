import { useEffect, useState } from 'react'
import { View, Pressable, KeyboardAvoidingView, Platform } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Screen, Txt, Button, Header } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { PinInput } from '../../ui/PinInput'
import { verifyTwoStep, forgotTwoStep, forgotTwoStepByEmail, verifyTwoStepByEmail } from '../../core/auth/session'
import { useU1222T } from '../../core/i18n/extra/ui1222'
import { usersApi } from '../../modules/users'
import { useAuthStore } from '../../core/auth/authStore'
import { markPinVerified } from '../../features/security/twoStepRecheck'
import { ApiError, errorMessage } from '../../shared/errors'
import { useParT } from '../../core/i18n/extra/parity'
import { useLocale } from '../../core/i18n'

/** Two-step verification at sign-in: the number is verified; the account's PIN finishes the sign-in. */
export default function TwoStepPin() {
  const t = useTheme()
  const par = useParT()
  const locale = useLocale()
  const router = useRouter()
  const { phone, challenge, resetAt } = useLocalSearchParams<{ phone: string; challenge: string; resetAt?: string }>()
  const [pin, setPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [resetWhen, setResetWhen] = useState<string | null>(resetAt || null)
  // 22 Dec (decision 3 = B): Forgot PIN? emails a code to the recovery email when the account has one.
  const u = useU1222T()
  const [emailed, setEmailed] = useState<{ masked: string; codeLength: number } | null>(null)
  const [code, setCode] = useState('')

  useEffect(() => {
    if (pin.length === 6) void submit()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pin])

  async function submit() {
    if (busy || pin.length < 6) return
    setBusy(true); setError(null)
    try {
      const res = await verifyTwoStep(phone!, challenge!, pin)
      // The PIN was just entered correctly: the weekly check starts its 7 days now (and can work offline).
      await markPinVerified(res.userId ?? useAuthStore.getState().userId, pin).catch(() => {})
      try {
        const me = await usersApi.me()
        if (!me.displayName || !me.displayName.trim()) { router.replace('/onboarding/profile'); return }
      } catch { /* the root layout takes them in on 'signedIn' */ }
    } catch (e) {
      setError(errorMessage(e)); setPin('')
    } finally { setBusy(false) }
  }

  async function forgot() {
    setError(null)
    try {
      const r = await forgotTwoStepByEmail(challenge!)
      setEmailed({ masked: r.maskedEmail, codeLength: r.codeLength || 6 }); setCode('')
      return
    } catch (e) {
      // No recovery email on this account: the 7-day wait, as before. Anything else is shown.
      if (!(e instanceof ApiError && e.status === 400 && /recovery email/i.test(e.message))) { setError(errorMessage(e)); return }
    }
    await waitSevenDays()
  }
  async function waitSevenDays() {
    setError(null); setEmailed(null)
    try { setResetWhen(await forgotTwoStep(challenge!)) } catch (e) { setError(errorMessage(e)) }
  }
  async function submitEmailCode() {
    if (busy || !emailed || code.length < emailed.codeLength) return
    setBusy(true); setError(null)
    try {
      await verifyTwoStepByEmail(phone!, challenge!, code)
      try {
        const me = await usersApi.me()
        if (!me.displayName || !me.displayName.trim()) { router.replace('/onboarding/profile'); return }
      } catch { /* the root layout takes them in on 'signedIn' */ }
    } catch (e) { setError(errorMessage(e)); setCode('') } finally { setBusy(false) }
  }
  const when = resetWhen ? new Date(resetWhen).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null

  return (
    <Screen>
      <Header title={par('par.2sv.title')} onBack={() => router.back()} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, paddingHorizontal: t.spacing.lg }}>
        {emailed ? (
          <View style={{ gap: t.spacing.md, marginTop: t.spacing.xl }}>
            <Txt size="xxl" weight="800">{u('u22.2sv.enterOtp')}</Txt>
            <Txt muted>{u('u22.2sv.emailCodeSent', { n: emailed.codeLength })} <Txt weight="700">{emailed.masked}</Txt></Txt>
            <Txt size="sm" muted>{u('u22.2sv.emailSignInNote')}</Txt>
            <View style={{ marginTop: t.spacing.md }}><PinInput value={code} onChange={(v) => setCode(v.replace(/\D/g, ''))} length={emailed.codeLength} reveal label={u('u22.2sv.enterOtp')} /></View>
            {error && <Txt color={t.colors.danger} size="sm">{error}</Txt>}
            <Button title={par('par.verify')} variant="gradient" onPress={submitEmailCode} loading={busy} disabled={code.length < emailed.codeLength} />
            <Pressable onPress={() => void waitSevenDays()} accessibilityRole="button" style={{ alignSelf: 'center', padding: 8 }}>
              <Txt weight="600" color={t.colors.textMuted}>{u('u22.2sv.waitInstead')}</Txt>
            </Pressable>
          </View>
        ) : <>
        <View style={{ gap: t.spacing.md, marginTop: t.spacing.xl }}>
          <Txt size="xxl" weight="800">{par('par.2sv.enterPin')}</Txt>
          <Txt muted>{par('par.2sv.enterPinHint')}</Txt>
        </View>
        <View style={{ marginTop: t.spacing.xl }}><PinInput value={pin} onChange={setPin} label={par('par.2sv.enterPin')} /></View>
        {error && <Txt color={t.colors.danger} size="sm" style={{ marginTop: t.spacing.md }}>{error}</Txt>}
        {when && <Txt size="sm" muted style={{ marginTop: t.spacing.md }}>{par('par.2sv.forgotDone', { date: when })}</Txt>}
        <View style={{ marginTop: t.spacing.xl, gap: t.spacing.md }}>
          <Button title={par('par.verify')} variant="gradient" onPress={submit} loading={busy} disabled={pin.length < 6} />
          {!when && (
            <Pressable onPress={forgot} accessibilityRole="button" style={{ alignSelf: 'center', padding: 8 }}>
              <Txt weight="600" color={t.colors.primary}>{par('par.2sv.forgot')}</Txt>
            </Pressable>
          )}
        </View>
        </>}
      </KeyboardAvoidingView>
    </Screen>
  )
}
