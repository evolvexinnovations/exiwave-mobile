import { useEffect, useRef, useState } from 'react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Screen, Txt, Button, Header } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { requestOtp, verifyOtp, signInWithFirebase } from '../../core/auth/session'
import { firebaseConfirmCode, firebaseRequestCode, firebaseHasPending, firebaseError, firebaseCode, FIREBASE_FALLBACK_CODES } from '../../core/auth/firebasePhone'
import { usersApi } from '../../modules/users'
import { errorMessage } from '../../shared/errors'
import { View, TextInput, Pressable, KeyboardAvoidingView, Platform, StyleSheet } from 'react-native'
import { useT } from '../../core/i18n'
import { waitForSmsCode, stopWaitingForSmsCode } from '../../features/auth/otpSms'

const LENGTH = 6

export default function OtpScreen() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const { phone, via } = useLocalSearchParams<{ phone: string; via?: 'firebase' | 'otp' }>()
  // Google's SMS first; switches to ExiWave's own code if Google throttles this phone (several tries in a row).
  const [viaFirebase, setViaFirebase] = useState(() => via === 'firebase' && firebaseHasPending(phone!))
  const useFirebase = viaFirebase
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [resendIn, setResendIn] = useState(30)
  const [resendCount, setResendCount] = useState(0)
  const input = useRef<TextInput>(null)

  useEffect(() => {
    const id = setInterval(() => setResendIn((n) => (n > 0 ? n - 1 : 0)), 1000)
    return () => clearInterval(id)
  }, [])

  // 2 Dec: automatic OTP reading — Android asks "Allow ExiWave to read this message?" when the SMS arrives.
  // Waits again after a resend; stops when the screen closes.
  useEffect(() => {
    let live = true
    void waitForSmsCode(LENGTH).then((c) => { if (live && c) setCode(c) })
    return () => { live = false; stopWaitingForSmsCode() }
  }, [viaFirebase, resendCount])

  useEffect(() => {
    if (code.length === LENGTH) void submit()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code])

  async function submit() {
    if (busy) return
    setError(null)
    setBusy(true)
    try {
      let r
      if (useFirebase) {
        let idToken: string
        try { idToken = await firebaseConfirmCode(code) } catch (e) { throw firebaseError(e) }
        r = await signInWithFirebase(phone!, idToken)
      } else {
        r = await verifyOtp(phone!, code)
      }
      // Two-step verification: this account has a PIN and this is a new phone.
      if (r.twoStep && !r.token) { router.replace({ pathname: '/onboarding/pin', params: { phone: phone!, challenge: r.twoStep.challengeId, resetAt: r.twoStep.resetAvailableAt ?? '' } } as never); return }
      if (r.newAccount) { router.replace('/onboarding/profile'); return }
      // Existing number that never finished setting up (no name yet) → ask for details now, once.
      try {
        const me = await usersApi.me()
        if (!me.displayName || !me.displayName.trim()) { router.replace('/onboarding/profile'); return }
      } catch { /* offline: the root layout will take them into the app on 'signedIn' */ }
    } catch (e) {
      setError(errorMessage(e))
      setCode('')
      // Google throttled this phone or the code session ended: send ExiWave's own code so sign-in can go on.
      const fc = (e as { code?: string })?.code ?? ''
      if (useFirebase && ((FIREBASE_FALLBACK_CODES as readonly string[]).includes(fc) || fc === 'auth/session-expired' || fc === 'auth/code-expired')) {
        try { await requestOtp(phone!); setViaFirebase(false); setResendIn(30); setError(tr('auth.newCodeSent')) } catch (e2) { setError(errorMessage(e2)) }
      }
    } finally {
      setBusy(false)
    }
  }

  async function resend() {
    setError(null)
    try {
      if (useFirebase) {
        try { await firebaseRequestCode(phone!) } catch (e) {
          if (!(FIREBASE_FALLBACK_CODES as readonly string[]).includes(firebaseCode(e)) && firebaseCode(e) !== 'auth/network-request-failed') throw firebaseError(e)
          await requestOtp(phone!)            // Google throttled this phone: send ExiWave's own code instead
          setViaFirebase(false)
        }
      } else await requestOtp(phone!)
      setResendIn(30); setResendCount((n) => n + 1)
    } catch (e) {
      setError(errorMessage(e))
    }
  }

  return (
    <Screen>
      <Header title={tr('onb.otp.title')} onBack={() => router.back()} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, paddingHorizontal: t.spacing.lg }}>
        <View style={{ gap: t.spacing.md, marginTop: t.spacing.xl }}>
          <Txt size="xxl" weight="800">{tr('onb.otp.enter')}</Txt>
          <Txt muted>{tr('onb.otp.sentTo')} {phone}. {tr('onb.otp.enterDigits')}</Txt>
        </View>

        <Pressable onPress={() => input.current?.focus()} style={{ flexDirection: 'row', gap: 10, marginTop: t.spacing.xl }}>
          {Array.from({ length: LENGTH }).map((_, i) => {
            const filled = i < code.length
            const active = i === code.length
            return (
              <View key={i} style={{ flex: 1, height: 58, borderRadius: t.radius.md, backgroundColor: t.colors.surface, borderWidth: active ? 2 : StyleSheet.hairlineWidth, borderColor: active ? t.colors.primary : t.colors.border, alignItems: 'center', justifyContent: 'center' }}>
                <Txt size="xxl" weight="700">{filled ? code[i] : ''}</Txt>
              </View>
            )
          })}
        </Pressable>
        <TextInput ref={input} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, LENGTH))} keyboardType="number-pad" autoFocus maxLength={LENGTH} textContentType="oneTimeCode" autoComplete="sms-otp" importantForAutofill="yes" style={{ position: 'absolute', opacity: 0, height: 1, width: 1 }} />

        {error && <Txt color={t.colors.danger} size="sm" style={{ marginTop: t.spacing.md }}>{error}</Txt>}

        <View style={{ marginTop: t.spacing.xl, gap: t.spacing.md }}>
          <Button title={tr('onb.otp.verify')} variant="gradient" onPress={submit} loading={busy} disabled={code.length < LENGTH} />
          <Pressable onPress={resendIn === 0 ? resend : undefined} style={{ alignSelf: 'center' }}>
            <Txt muted={resendIn > 0} color={resendIn === 0 ? t.colors.primary : undefined} weight="600">
              {resendIn > 0 ? `${tr('onb.otp.resendIn')} ${resendIn}s` : tr('onb.otp.resend')}
            </Txt>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  )
}
