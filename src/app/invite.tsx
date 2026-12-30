import { useRef, useState } from 'react'
import { View, ScrollView, Share, Platform, ToastAndroid, Alert } from 'react-native'
import { useRouter } from 'expo-router'
import * as Clipboard from 'expo-clipboard'
import * as Sharing from 'expo-sharing'
import { File, Paths } from 'expo-file-system'
import { Buffer } from 'buffer'
import type Svg from 'react-native-svg'
import { Screen, Txt, Header, Card, Button } from '../ui/components'
import { useTheme } from '../ui/theme'
import { QrCode } from '../ui/QrCode'
import { BrandLogo } from '../features/calls/BrandLogo'
import { APP_CONFIG } from '../core/config'
import { useO4T } from '../core/i18n/extra/owner1204'
import { inviteLink, inviteMessage, pngBase64 } from '../features/invite/inviteModel'

/**
 * Invite a friend (4 Dec, owner): a QR code they can scan with their camera, plus Share link, Send QR code
 * (the code as a picture, through any app) and Copy link. Nothing about the friend is collected.
 */
export default function InviteScreen() {
  const t = useTheme()
  const o4 = useO4T()
  const router = useRouter()
  const svg = useRef<Svg>(null)
  const [busy, setBusy] = useState(false)
  const link = inviteLink(APP_CONFIG.inviteUrl)
  const message = inviteMessage(o4('o4.inv.text'), link)

  const shareLink = () => { void Share.share({ message }).catch(() => {}) }
  async function shareQr() {
    setBusy(true)
    try {
      const data = await new Promise<string | null>((resolve) => {
        const s = svg.current as unknown as { toDataURL?: (cb: (d: string) => void, o?: { width: number; height: number }) => void } | null
        if (!s?.toDataURL) return resolve(null)
        const timer = setTimeout(() => resolve(null), 4000)
        s.toDataURL((d) => { clearTimeout(timer); resolve(d) }, { width: 720, height: 720 })
      })
      const b64 = pngBase64(data)
      if (!b64 || !(await Sharing.isAvailableAsync())) throw new Error('no-image')
      const file = new File(Paths.cache, 'exiwave-invite-qr.png')
      if (file.exists) file.delete()
      file.create()
      file.write(new Uint8Array(Buffer.from(b64, 'base64')))
      await Sharing.shareAsync(file.uri, { mimeType: 'image/png', dialogTitle: o4('o4.inv.title') })
    } catch {
      if (Platform.OS === 'android') ToastAndroid.show(o4('o4.inv.qrFailed'), ToastAndroid.SHORT)
      shareLink()
    } finally { setBusy(false) }
  }
  async function copy() {
    await Clipboard.setStringAsync(link).catch(() => {})
    if (Platform.OS === 'android') ToastAndroid.show(o4('o4.inv.copied'), ToastAndroid.SHORT); else Alert.alert(o4('o4.inv.copied'))
  }

  return (
    <Screen>
      <Header title={o4('o4.inv.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.lg, alignItems: 'center' }}>
        <Txt muted style={{ textAlign: 'center' }}>{o4('o4.inv.lead')}</Txt>
        <Card style={{ alignItems: 'center', gap: 12, padding: 20, backgroundColor: '#fff' }}>
          <View accessible accessibilityLabel={`${o4('o4.inv.scanHint')}: ${link}`}>
            <QrCode value={link} size={240} svgRef={svg} />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <BrandLogo size={22} />
            <Txt weight="800" color="#111">{o4('o4.inv.scanHint')}</Txt>
          </View>
          <Txt size="sm" color="#444" selectable>{link}</Txt>
        </Card>
        <View style={{ alignSelf: 'stretch', gap: 10 }}>
          <Button title={o4('o4.inv.shareQr')} icon="qr-code-outline" loading={busy} onPress={() => void shareQr()} />
          <Button title={o4('o4.inv.shareLink')} icon="share-social-outline" variant="secondary" onPress={shareLink} />
          <Button title={o4('o4.inv.copy')} icon="copy-outline" variant="ghost" onPress={() => void copy()} />
        </View>
      </ScrollView>
    </Screen>
  )
}
