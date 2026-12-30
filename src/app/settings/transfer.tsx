import { useRef, useState } from 'react'
import { View, ScrollView, Pressable, Alert } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { Screen, Txt, Header, Card, Button, Row } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { QrCode } from '../../ui/QrCode'
import { useAuthStore } from '../../core/auth/authStore'
import { useChatTransfer, startSending, startReceiving, cancelTransfer } from '../../features/transfer/chatTransfer'
import { parseTransferQr } from '../../features/transfer/chatPackage'
import { useParT } from '../../core/i18n/extra/parity'
import { useT } from '../../core/i18n'

/**
 * Settings → Transfer chats (WhatsApp): move chats, settings and recent media to a new phone directly,
 * without a cloud backup. Old phone: "Send"; new phone (signed in to the same number): "Receive" + scan.
 */
export default function TransferChats() {
  const t = useTheme()
  const par = useParT()
  const tr = useT()
  const router = useRouter()
  const userId = useAuthStore((s) => s.userId)
  const st = useChatTransfer()
  const [scanning, setScanning] = useState(false)
  const [perm, requestPerm] = useCameraPermissions()
  const handled = useRef(false)
  const busy = st.phase !== 'idle' && st.phase !== 'done' && st.phase !== 'failed'

  async function scan() {
    if (!perm?.granted) { const r = await requestPerm(); if (!r.granted) { Alert.alert(par('par.cameraNeeded')); return } }
    handled.current = false
    setScanning(true)
  }
  if (scanning) {
    return (
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={(r) => { if (handled.current || !parseTransferQr(r.data) || !userId) return; handled.current = true; setScanning(false); void startReceiving(r.data, userId) }} />
        <Pressable onPress={() => setScanning(false)} accessibilityRole="button" accessibilityLabel={tr('common.cancel')} style={{ position: 'absolute', top: 48, left: 16, padding: 10, borderRadius: 24, backgroundColor: 'rgba(0,0,0,0.5)' }}>
          <Ionicons name="close" size={26} color="#fff" />
        </Pressable>
        <Txt color="#fff" weight="700" style={{ position: 'absolute', bottom: 60, alignSelf: 'center' }}>{par('par.tr.scanHint')}</Txt>
      </View>
    )
  }

  const phaseText: Record<string, string> = {
    preparing: par('par.tr.preparing'), waiting: par('par.tr.waiting'), sending: par('par.tr.sending'),
    receiving: par('par.tr.receiving'), applying: par('par.tr.applying'), done: par('par.tr.done'), failed: par('par.tr.failed')
  }
  return (
    <Screen>
      <Header title={par('par.tr.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.lg }}>
        <View style={{ alignItems: 'center', gap: 10 }}>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="phone-portrait-outline" size={34} color={t.colors.primary} /></View>
          <Txt muted size="sm" style={{ textAlign: 'center' }}>{par('par.tr.intro')}</Txt>
        </View>

        {st.phase === 'idle' && (
          <>
            <Card style={{ gap: 10 }}>
              <Row><Ionicons name="arrow-up-circle-outline" size={22} color={t.colors.primary} /><Txt weight="800" style={{ flex: 1 }}>{par('par.tr.oldPhone')}</Txt></Row>
              <Txt size="sm" muted>{par('par.tr.oldHint')}</Txt>
              <Button title={par('par.tr.send')} variant="gradient" onPress={() => { if (userId) void startSending(userId) }} />
            </Card>
            <Card style={{ gap: 10 }}>
              <Row><Ionicons name="arrow-down-circle-outline" size={22} color={t.colors.primary} /><Txt weight="800" style={{ flex: 1 }}>{par('par.tr.newPhone')}</Txt></Row>
              <Txt size="sm" muted>{par('par.tr.newHint')}</Txt>
              <Button title={par('par.tr.receive')} icon="qr-code-outline" variant="secondary" onPress={() => void scan()} />
            </Card>
          </>
        )}

        {st.phase !== 'idle' && (
          <Card style={{ gap: 14, alignItems: 'center' }}>
            {st.role === 'send' && st.phase === 'waiting' && st.qr && (
              <View style={{ padding: 12, backgroundColor: '#fff', borderRadius: 16 }}><QrCode value={st.qr} size={220} /></View>
            )}
            <Txt weight="800" style={{ textAlign: 'center' }}>{phaseText[st.phase] ?? ''}</Txt>
            {(st.phase === 'sending' || st.phase === 'receiving') && (
              <View style={{ alignSelf: 'stretch', height: 8, borderRadius: 4, backgroundColor: t.colors.surfaceAlt, overflow: 'hidden' }}>
                <View style={{ width: `${Math.round(st.progress * 100)}%`, height: 8, backgroundColor: t.colors.primary }} />
              </View>
            )}
            {!!st.summary && <Txt size="sm" muted>{par('par.tr.summary', { m: st.summary.messages, f: st.summary.media })}</Txt>}
            {st.phase === 'waiting' && !st.movedAway && <Txt size="xs" faint style={{ textAlign: 'center' }}>{par('par.tr.waitingHint')}</Txt>}
            {/* 30 Dec (owner): the new phone signed in — this phone's sign-out waits for the transfer. */}
            {st.role === 'send' && st.movedAway && st.phase !== 'done' && (
              <Row style={{ alignSelf: 'stretch', gap: 8, padding: 10, borderRadius: 12, backgroundColor: t.colors.accentSoft, alignItems: 'flex-start' }}>
                <Ionicons name="information-circle-outline" size={20} color={t.colors.primary} />
                <Txt size="sm" style={{ flex: 1 }}>{par('par.tr.movedAway')}</Txt>
              </Row>
            )}
            {st.role === 'send' && st.movedAway && st.phase === 'done' && <Txt size="sm" muted style={{ textAlign: 'center' }}>{par('par.tr.doneSignOut')}</Txt>}
            {st.phase === 'failed' && <Txt size="sm" color={t.colors.danger} style={{ textAlign: 'center' }}>{st.error === 'other account' ? par('par.tr.otherAccount') : st.error === 'too large' ? par('par.tr.tooLarge') : par('par.tr.failedHint')}</Txt>}
            {busy ? <Button title={tr('common.cancel')} variant="secondary" onPress={() => void cancelTransfer()} />
              : <Button title={par('par.ok')} onPress={() => { void cancelTransfer(); if (st.phase === 'done' && st.role === 'receive') router.replace('/(tabs)') }} />}
          </Card>
        )}
        <Txt size="xs" faint>{par('par.tr.privacy')}</Txt>
      </ScrollView>
    </Screen>
  )
}
