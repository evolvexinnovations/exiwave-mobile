import { useRef, useState } from 'react'
import { View, TextInput, Modal, Pressable, Alert } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import * as Clipboard from 'expo-clipboard'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { Screen, Txt, Header, Button } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { inviteTokenFrom } from '../../modules/parity'
import { callTokenFrom } from '../../features/chat/formatting'
import { useParT } from '../../core/i18n/extra/parity'
import { useT } from '../../core/i18n'

/** Join a group with a link someone sent (paste it, or scan the group's QR code). */
export default function JoinWithLink() {
  const t = useTheme()
  const par = useParT()
  const tr = useT()
  const router = useRouter()
  const [text, setText] = useState('')
  const [scan, setScan] = useState(false)
  const [perm, requestPerm] = useCameraPermissions()
  const handled = useRef(false)
  const token = inviteTokenFrom(text)
  const open = (tok: string) => router.replace({ pathname: '/join/[token]', params: { token: tok } } as never)
  /** Call links ("…/call/<token>") open the call screen; anything else is treated as a group link. */
  const route = (v: string): boolean => {
    if (/\/call\/|exiwave:\/\/call\//.test(v)) { const c = callTokenFrom(v); if (c) { router.replace({ pathname: '/call/[token]', params: { token: c } } as never); return true } }
    const tok = inviteTokenFrom(v); if (tok) { open(tok); return true }
    return false
  }

  async function paste() {
    const v = await Clipboard.getStringAsync().catch(() => '')
    setText(v)
    route(v)
  }
  async function startScan() {
    if (!perm?.granted) { const r = await requestPerm(); if (!r.granted) { Alert.alert(par('par.cameraNeeded')); return } }
    handled.current = false
    setScan(true)
  }

  return (
    <Screen>
      <Header title={par('par.join.paste')} onBack={() => router.back()} />
      <View style={{ padding: t.spacing.lg, gap: t.spacing.md }}>
        <TextInput value={text} onChangeText={setText} placeholder={par('par.join.pasteHint')} placeholderTextColor={t.colors.textFaint} autoCapitalize="none" autoCorrect={false}
          accessibilityLabel={par('par.join.pasteHint')} style={{ color: t.colors.text, fontSize: t.font.md, backgroundColor: t.colors.surface, borderRadius: 12, borderWidth: 1, borderColor: t.colors.border, paddingHorizontal: 14, paddingVertical: 12 }} />
        {!!text.trim() && !token && <Txt size="sm" color={t.colors.danger}>{par('par.join.invalid')}</Txt>}
        <Button title={par('par.join.join')} variant="gradient" disabled={!token} onPress={() => { route(text) }} />
        <Button title={par('par.paste')} variant="secondary" icon="clipboard-outline" onPress={() => { void paste() }} />
        <Button title={par('par.scanCode')} variant="secondary" icon="scan-outline" onPress={() => { void startScan() }} />
      </View>
      <Modal visible={scan} animationType="slide" onRequestClose={() => setScan(false)}>
        <View style={{ flex: 1, backgroundColor: '#000' }}>
          <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={(r) => { if (handled.current) return; if (!callTokenFrom(r.data) && !inviteTokenFrom(r.data)) return; handled.current = true; setScan(false); route(r.data) }} />
          <Pressable onPress={() => setScan(false)} accessibilityRole="button" accessibilityLabel={tr('common.cancel')} style={{ position: 'absolute', top: 48, left: 16, padding: 10, borderRadius: 24, backgroundColor: 'rgba(0,0,0,0.5)' }}>
            <Ionicons name="close" size={26} color="#fff" />
          </Pressable>
        </View>
      </Modal>
    </Screen>
  )
}
