import { useEffect, useState } from 'react'
import { waitForSmsCode, stopWaitingForSmsCode } from '../../features/auth/otpSms'
import { View, ScrollView, KeyboardAvoidingView, Platform } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useQueryClient } from '@tanstack/react-query'
import { Screen, Txt, Header, Card, Button, Field } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { PhoneInput } from '../../ui/PhoneInput'
import { useMe } from '../../hooks/useMe'
import { changeNumberApi } from '../../modules/round5'
import { tokenStorage } from '../../core/auth/tokenStorage'
import { useAuthStore } from '../../core/auth/authStore'
import { updateAccountInfo } from '../../core/auth/accounts'
import { errorMessage } from '../../shared/errors'
import { useParT } from '../../core/i18n/extra/parity'

type Step = 'intro' | 'numbers' | 'code' | 'done'

/**
 * Settings → Account → Change number (WhatsApp): your account, chats, groups and settings move to the
 * new number. We confirm the old number, send a code to the new one, and switch once it's verified.
 */
export default function ChangeNumber() {
  const t = useTheme()
  const par = useParT()
  const router = useRouter()
  const qc = useQueryClient()
  const me = useMe()
  const deviceId = useAuthStore((s) => s.deviceId)
  const myId = useAuthStore((s) => s.userId)
  const [step, setStep] = useState<Step>('intro')
  const [oldNat, setOldNat] = useState(''); const [oldE164, setOldE164] = useState('')
  const [newNat, setNewNat] = useState(''); const [newE164, setNewE164] = useState(''); const [newOk, setNewOk] = useState(false)
  const [code, setCode] = useState('')
  const [codeLen, setCodeLen] = useState(6)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const current = me.data?.phoneNumber ?? ''
  const [sent, setSent] = useState(0)
  // 2 Dec: automatic OTP reading for the new number's code (Android asks first).
  useEffect(() => {
    if (step !== 'code') return
    let live = true
    void waitForSmsCode(codeLen).then((c) => { if (live && c) setCode(c) })
    return () => { live = false; stopWaitingForSmsCode() }
  }, [step, sent, codeLen])

  async function sendCode() {
    setErr(null)
    if (current && oldE164 !== current) { setErr(par('par.cn.oldWrong')); return }
    setBusy(true)
    try {
      const r = await changeNumberApi.request(newE164)
      setCodeLen(r.codeLength)
      if (!r.delivered) setErr(par('par.cn.notDelivered'))
      setStep('code'); setSent((n) => n + 1)
    } catch (e) { setErr(errorMessage(e)) } finally { setBusy(false) }
  }
  async function verify() {
    setBusy(true); setErr(null)
    try {
      const r = await changeNumberApi.verify(newE164, code.trim())
      if (deviceId) await tokenStorage.rememberDevice(r.phoneNumber, deviceId).catch(() => {})
      // 30 Dec: Settings → Accounts shows the saved number - move it to the new one too.
      if (myId) await updateAccountInfo(myId, { phone: r.phoneNumber }).catch(() => {})
      await qc.invalidateQueries({ queryKey: ['me'] })
      setStep('done')
    } catch (e) { setErr(errorMessage(e)) } finally { setBusy(false) }
  }

  return (
    <Screen>
      <Header title={par('par.cn.title')} onBack={() => (step === 'code' ? setStep('numbers') : router.back())} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.lg }} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: 'center', gap: 10 }}>
            <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={step === 'done' ? 'checkmark-done' : 'swap-horizontal'} size={34} color={t.colors.primary} />
            </View>
          </View>
          {step === 'intro' && (
            <>
              <Txt weight="800" size="lg" style={{ textAlign: 'center' }}>{par('par.cn.introTitle')}</Txt>
              <Card style={{ gap: 10 }}>
                <Txt size="sm">{par('par.cn.intro1')}</Txt>
                <Txt size="sm">{par('par.cn.intro2')}</Txt>
                <Txt size="sm" muted>{par('par.cn.intro3')}</Txt>
              </Card>
              <Button title={par('par.cn.next')} onPress={() => setStep('numbers')} />
            </>
          )}
          {step === 'numbers' && (
            <>
              <Txt size="sm" muted>{par('par.cn.enterOld')}</Txt>
              <PhoneInput label={par('par.cn.old')} value={oldNat} onChange={(n, e) => { setOldNat(n); setOldE164(e) }} />
              <Txt size="sm" muted>{par('par.cn.enterNew')}</Txt>
              <PhoneInput label={par('par.cn.new')} value={newNat} onChange={(n, e, ok) => { setNewNat(n); setNewE164(e); setNewOk(ok) }} />
              {err && <Txt size="sm" color={t.colors.danger}>{err}</Txt>}
              <Button title={par('par.cn.sendCode')} onPress={sendCode} loading={busy} disabled={!newOk || !oldE164 || newE164 === oldE164} />
            </>
          )}
          {step === 'code' && (
            <>
              <Txt style={{ textAlign: 'center' }}>{par('par.cn.codeSent', { phone: newE164 })}</Txt>
              <Field label={par('par.cn.code')} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, codeLen))} keyboardType="number-pad" maxLength={codeLen} autoFocus textContentType="oneTimeCode" autoComplete="sms-otp" />
              {err && <Txt size="sm" color={t.colors.danger}>{err}</Txt>}
              <Button title={par('par.cn.verify')} onPress={verify} loading={busy} disabled={code.length < codeLen} />
              <Button title={par('par.cn.resend')} variant="ghost" onPress={sendCode} disabled={busy} />
            </>
          )}
          {step === 'done' && (
            <>
              <Txt weight="800" size="lg" style={{ textAlign: 'center' }}>{par('par.cn.done', { phone: newE164 })}</Txt>
              <Txt size="sm" muted style={{ textAlign: 'center' }}>{par('par.cn.doneHint')}</Txt>
              <Button title={par('par.ok')} onPress={() => router.back()} />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  )
}
