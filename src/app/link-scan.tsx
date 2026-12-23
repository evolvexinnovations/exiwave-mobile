import { useRef, useState } from 'react'
import { View, Pressable, Alert } from 'react-native'
import { useRouter } from 'expo-router'
import { sharePhonebook } from '../features/contacts/phonebookShare'
import { useQueryClient } from '@tanstack/react-query'
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Header, Button, Field } from '../ui/components'
import { useTheme, BRAND, FEATURE } from '../ui/theme'
import { linkApi } from '../modules/link'
import { startHistorySync } from '../features/chat/historySync'
import { errorMessage } from '../shared/errors'
import { useT } from '../core/i18n'

/** Parse "exiwave-link:<linkId>:<nonce>" from a scanned QR. */
function parseQr(data: string): { linkId: string; nonce: string } | null {
  if (!data.startsWith('exiwave-link:')) return null
  const rest = data.slice('exiwave-link:'.length)
  const i = rest.indexOf(':')
  if (i < 0) return null
  return { linkId: rest.slice(0, i), nonce: rest.slice(i + 1) }
}

export default function LinkScan() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const [permission, requestPermission] = useCameraPermissions()
  const [busy, setBusy] = useState(false)
  const [manual, setManual] = useState(false)
  const [code, setCode] = useState('')
  const handled = useRef(false)
  const qc = useQueryClient()

  async function approve(body: { linkId?: string; nonce?: string; code?: string }) {
    if (busy) return
    setBusy(true)
    try {
      const r = await linkApi.approve(body)
      // Hand the new device your recent chats (end-to-end encrypted to that device only), in the background.
      if (r.deviceId) void startHistorySync(r.deviceId)
      // …and your saved contact names, once the new device has published its keys.
      for (const ms of [8000, 30000]) setTimeout(() => { void sharePhonebook() }, ms)
      // The Linked devices screen underneath still holds the old (empty) list — refresh it now.
      void qc.invalidateQueries({ queryKey: ['devices'] })
      Alert.alert(tr('link.linked'), tr('link.linkedBody'), [
        { text: tr('common.done'), onPress: () => router.back() }
      ])
    } catch (e) {
      handled.current = false
      Alert.alert(tr('link.couldNot'), errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  function onScan(r: BarcodeScanningResult) {
    if (handled.current) return
    const parsed = parseQr(r.data)
    if (!parsed) return
    handled.current = true
    void approve(parsed)
  }

  // Manual code entry fallback
  if (manual) {
    return (
      <Screen padded>
        <Header title={tr('link.enterCode')} onBack={() => setManual(false)} />
        <View style={{ gap: t.spacing.md, marginTop: t.spacing.lg }}>
          <Txt muted>{tr('link.codeHint')}</Txt>
          <Field label={tr('link.code')} value={code} onChangeText={(v) => setCode(v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))} autoCapitalize="characters" autoFocus maxLength={8} placeholder="ABCD2345" />
          <Button title={tr('link.linkDevice')} variant="gradient" loading={busy} disabled={code.length < 8} onPress={() => approve({ code })} />
        </View>
      </Screen>
    )
  }

  if (!permission) {
    return <Screen><Header title={tr('linked.linkDevice')} onBack={() => router.back()} /></Screen>
  }

  if (!permission.granted) {
    return (
      <Screen padded>
        <Header title={tr('linked.linkDevice')} onBack={() => router.back()} />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: t.spacing.md }}>
          <Ionicons name="camera-outline" size={48} color={t.colors.textFaint} />
          <Txt muted style={{ textAlign: 'center' }}>{tr('link.permCamera')}</Txt>
          <Button title={tr('link.allowCamera')} variant="gradient" onPress={requestPermission} />
          <Pressable onPress={() => setManual(true)}><Txt color={FEATURE.chats} weight="600">{tr('link.enterInstead')}</Txt></Pressable>
        </View>
      </Screen>
    )
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={onScan} />
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }} pointerEvents="box-none">
        <Header title="" onBack={() => router.back()} />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 240, height: 240, borderRadius: 24, borderWidth: 3, borderColor: BRAND.cyan, backgroundColor: 'transparent' }} />
          <Txt color="#fff" weight="600" style={{ marginTop: 20, textAlign: 'center', paddingHorizontal: 32 }}>
            {tr('link.point')}
          </Txt>
        </View>
        <Pressable onPress={() => setManual(true)} style={{ marginBottom: 48, backgroundColor: 'rgba(255,255,255,0.15)', paddingHorizontal: 20, paddingVertical: 12, borderRadius: 24 }}>
          <Txt color="#fff" weight="600">{tr('link.enterInstead')}</Txt>
        </Pressable>
      </View>
    </View>
  )
}
