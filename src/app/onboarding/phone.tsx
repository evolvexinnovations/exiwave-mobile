import { useState } from 'react'
import { View, KeyboardAvoidingView, Platform } from 'react-native'
import { useRouter } from 'expo-router'
import { Screen, Txt, Field, Button } from '../../ui/components'
import { BrandLogo } from '../../features/calls/BrandLogo'
import { useTheme } from '../../ui/theme'
import { requestOtp, signInWithPasskey } from '../../core/auth/session'
import { useParT } from '../../core/i18n/extra/parity'
import { passkeySupported } from '../../features/auth/passkeys'
import { firebaseAvailable, firebaseRequestCode, firebaseError, firebaseCode } from '../../core/auth/firebasePhone'
import { errorMessage, ApiError } from '../../shared/errors'
import { countryOfE164 } from '../../shared/countries'
import { useO4T } from '../../core/i18n/extra/owner1204'
import { useAuthStore } from '../../core/auth/authStore'
import { useT } from '../../core/i18n'
import { PhoneInput } from '../../ui/PhoneInput'
import { useFixT } from '../../core/i18n/extra/fixes1102'
import { phoneHint } from '../../ui/offline'

export default function PhoneScreen() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const notice = useAuthStore((s) => s.notice)
  const clearNotice = useAuthStore((s) => s.clearNotice)
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const par = useParT()
  const [pkBusy, setPkBusy] = useState(false)
  const passkeyOk = passkeySupported()
  async function signInPasskey() {
    setPkBusy(true); setError(null)
    try {
      const r = await signInWithPasskey(normalized)
      if (r.twoStep && !r.token) router.replace({ pathname: '/onboarding/pin', params: { phone: normalized, challenge: r.twoStep.challengeId, resetAt: r.twoStep.resetAvailableAt ?? '' } } as never)
    } catch (e) { setError(errorMessage(e, par('par.pk.failed'))) } finally { setPkBusy(false) }
  }
  const [error, setError] = useState<string | null>(null)

  const [normalized, setNormalized] = useState('')
  const [plausibleNo, setPlausibleNo] = useState(false)
  const fx = useFixT()
  const o4 = useO4T()
  const hint = phoneHint(phone, plausibleNo)

  async function submit() {
    setError(null)
    clearNotice()
    setBusy(true)
    try {
      // Google sends the SMS (Firebase Phone Auth). If Firebase can't run on this device, use ExiWave's own OTP.
      let via: 'firebase' | 'otp' = 'otp'
      if (firebaseAvailable()) {
        try { await firebaseRequestCode(normalized); via = 'firebase' }
        catch (e) {
          const code = firebaseCode(e)
          // Only a wrong number stays here. Anything else — Google throttling this phone after several
          // tries, quota, Firebase not usable on this build/device, network — uses ExiWave's own code.
          if (code === 'auth/invalid-phone-number') throw firebaseError(e)
          if (__DEV__) console.warn('[auth] firebase unavailable, using backend OTP:', code || e)
          await requestOtp(normalized)
        }
      } else {
        await requestOtp(normalized)
      }
      router.push({ pathname: '/onboarding/otp', params: { phone: normalized, via } })
    } catch (e) {
      // 4 Dec: sign-up / sign-in can be limited by country (Super Admin setting); say so in the person's language.
      if (e instanceof ApiError && e.code === 'COUNTRY_NOT_AVAILABLE') {
        const c = countryOfE164(normalized)
        setError(c ? o4('o4.country.blocked', { country: c.name }) : o4('o4.country.blockedGeneric'))
      } else setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Screen padded>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <View style={{ flex: 1, justifyContent: 'center', gap: t.spacing.xl }}>
          <View style={{ alignItems: 'center', gap: t.spacing.md }}>
            <BrandLogo size={72} />
            <Txt size="display" weight="800">ExiWave</Txt>
            <Txt muted size="md">{tr('onb.phone.slogan')}</Txt>
          </View>

          <View style={{ gap: t.spacing.md }}>
            <Txt size="lg" weight="700">{tr('onb.phone.enter')}</Txt>
            <Txt muted>{tr('onb.phone.hint')}</Txt>
            <PhoneInput label={tr('common.phoneNumber')} value={phone} autoFocus onSubmitEditing={submit}
              onChange={(national, e164, ok) => { setPhone(national); setNormalized(e164); setPlausibleNo(ok) }} />
            {(error || notice)
              ? <Txt color={t.colors.danger} size="sm">{error ?? notice}</Txt>
              : hint && <Txt color={t.colors.danger} size="sm">{fx(hint === 'tooLong' ? 'fx.phone.tooLong' : 'fx.phone.invalid')}</Txt>}
          </View>

          <Button title={tr('common.continue')} variant="gradient" onPress={submit} loading={busy} disabled={!plausibleNo} />
          {passkeyOk && <Button title={par('par.pk.signIn')} icon="finger-print" variant="secondary" onPress={signInPasskey} loading={pkBusy} disabled={!plausibleNo} />}
          <Txt faint size="xs" style={{ textAlign: 'center' }}>{tr('onb.phone.terms')}</Txt>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  )
}
