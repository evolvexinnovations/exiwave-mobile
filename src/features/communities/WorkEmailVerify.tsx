import { useState } from 'react'
import { View, TextInput, Alert, KeyboardAvoidingView, Platform, ScrollView } from 'react-native'
import { Modal } from '../../ui/SheetModal'
import { Ionicons } from '@expo/vector-icons'
import { useQueryClient } from '@tanstack/react-query'
import { Screen, Txt, Row, Button, IconButton } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { verificationApi } from '../../modules/circles'
import { errorMessage } from '../../shared/errors'
import { useW8T } from '../../core/i18n/extra/wave8'
import type { Sector } from '../../modules/types'
import { SECTOR_COLOR } from './sectors'
import { isPersonalEmail } from './workEmail'
import { useVerifiedEmail } from './verifiedEmail'

/**
 * Step 1 of community verification: prove an official work email (address + organization → 6-digit code by
 * email). This proves the mailbox only — the tick comes after ExiWave reviews the request and documents on its
 * website. The server decides what counts (no personal mailboxes; government/education need official domains);
 * the app pre-checks the obvious cases. Rendered inline in the verification screen (or as a sheet).
 */
export function WorkEmailVerify({ visible, onClose, circleId, sector, inline, onVerified }:
  { visible?: boolean; onClose?: () => void; circleId: string; sector: Sector; sectorLabel?: string; inline?: boolean; onVerified?: (email: string) => void }) {
  const t = useTheme()
  const w = useW8T()
  const qc = useQueryClient()
  const [email, setEmail] = useState('')
  const [org, setOrg] = useState('')
  const [code, setCode] = useState('')
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const color = SECTOR_COLOR[sector]
  const remember = useVerifiedEmail((s) => s.set)

  function reset() { setCode(''); setSentTo(null); setBusy(false) }
  function close() { reset(); onClose?.() }

  async function send() {
    const e = email.trim()
    if (isPersonalEmail(e)) { Alert.alert(w('w8.we.title'), w('w8.we.personal')); return }
    setBusy(true)
    try {
      const r = await verificationApi.emailStart(circleId, e, org.trim())
      setSentTo(r.sentTo)
    } catch (err) { Alert.alert(w('w8.we.title'), errorMessage(err)) }
    finally { setBusy(false) }
  }

  async function verify() {
    setBusy(true)
    try {
      await verificationApi.emailConfirm(circleId, code)
      remember(circleId, email)
      await qc.invalidateQueries({ queryKey: ['circle'] })
      Alert.alert('✓', w('w8.we.done'))
      onVerified?.(email.trim().toLowerCase())
      close()
    } catch (err) { setBusy(false); Alert.alert(w('w8.we.title'), errorMessage(err)) }
  }

  const input = { backgroundColor: t.colors.surface, borderRadius: 14, borderWidth: 1, borderColor: t.colors.border, paddingHorizontal: 14, height: 50, color: t.colors.text, fontSize: 16 }
  const hint = sector === 'GOVERNMENT' ? w('w8.we.govHint') : sector === 'EDUCATION' ? w('w8.we.eduHint') : w('w8.we.orgHint')

  const content = (
    <View style={{ gap: 14 }}>
            <Row gap={10} style={{ alignItems: 'flex-start', padding: 12, borderRadius: 14, backgroundColor: t.colors.surfaceAlt }}>
              <Ionicons name="mail" size={20} color={color} style={{ marginTop: 2 }} />
              <View style={{ flex: 1, gap: 4 }}>
                <Txt size="sm">{w('w8.we.intro')}</Txt>
                <Txt size="sm" weight="700" color={color}>{hint}</Txt>
              </View>
            </Row>
            {!sentTo ? (<>
              <Txt size="sm" weight="700" muted>{w('w8.we.email')}</Txt>
              <TextInput value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="emailAddress"
                placeholder={sector === 'GOVERNMENT' ? 'name@department.gov.in' : sector === 'EDUCATION' ? 'name@college.ac.in' : 'name@company.com'} placeholderTextColor={t.colors.textFaint} style={input} />
              <Txt size="sm" weight="700" muted>{w('w8.we.org')}</Txt>
              <TextInput value={org} onChangeText={setOrg} maxLength={120} placeholder={w('w8.we.org')} placeholderTextColor={t.colors.textFaint} style={input} />
              <Button title={w('w8.we.send')} variant="gradient" loading={busy} disabled={!/.+@.+\..+/.test(email.trim()) || !org.trim()} onPress={send} />
            </>) : (<>
              <Txt>{w('w8.we.sentTo').replace('{to}', sentTo)}</Txt>
              <TextInput value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" maxLength={6} placeholder="000000" placeholderTextColor={t.colors.textFaint}
                style={[input, { fontSize: 28, letterSpacing: 8, textAlign: 'center', height: 60 }]} autoFocus />
              <Button title={w('w8.we.verify')} variant="gradient" loading={busy} disabled={code.length !== 6} onPress={verify} />
              <Button title={w('w8.we.resend')} variant="secondary" onPress={reset} />
            </>)}
    </View>
  )
  if (inline) return content
  return (
    <Modal visible={!!visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <Screen padded>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
          <Row style={{ paddingVertical: t.spacing.md }}>
            <Txt size="xl" weight="800" style={{ flex: 1 }}>{w('w8.we.title')}</Txt>
            <IconButton name="close" onPress={close} />
          </Row>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 40 }}>{content}</ScrollView>
        </KeyboardAvoidingView>
      </Screen>
    </Modal>
  )
}
