import { useState } from 'react'
import { View, Pressable, Modal, Linking, useWindowDimensions, ActivityIndicator } from 'react-native'
import { WebView } from 'react-native-webview'
import { LinearGradient } from 'expo-linear-gradient'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useR5T } from '../../core/i18n/extra/r1205'
import type { InstagramCardInfo } from './instagramCardModel'
import { bubbleCardWidth } from './cardSize'

const IG = ['#F58529', '#DD2A7B', '#8134AF'] as const

/** Card under a message with an Instagram reel / post link; tap → plays in a window over the chat. */
export function InstagramCard({ info, mine, onLongPress }: { info: InstagramCardInfo; mine: boolean; onLongPress?: () => void }) {
  const t = useTheme()
  const r5 = useR5T()
  const [open, setOpen] = useState(false)
  const cardW = bubbleCardWidth(useWindowDimensions().width)
  return (
    <>
      <Pressable onPress={() => setOpen(true)} onLongPress={onLongPress} delayLongPress={250} accessibilityRole="button" accessibilityLabel={r5(info.kind === 'reel' ? 'r5.ig.reel' : 'r5.ig.post')}
        style={({ pressed }) => [{ borderRadius: 12, overflow: 'hidden', marginBottom: 6, width: cardW, backgroundColor: mine ? 'rgba(255,255,255,0.12)' : t.colors.accentSoft }, pressed && { opacity: 0.85 }]}>
        <LinearGradient colors={IG} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: cardW, height: Math.round(cardW * 3 / 4), alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="logo-instagram" size={44} color="#fff" />
          <View style={{ position: 'absolute', width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center', bottom: 14, right: 14 }}>
            <Ionicons name="play" size={24} color="#fff" style={{ marginLeft: 3 }} />
          </View>
        </LinearGradient>
        <Row gap={6} style={{ paddingHorizontal: 10, paddingVertical: 8 }}>
          <Ionicons name="logo-instagram" size={15} color={mine ? '#fff' : '#DD2A7B'} />
          <Txt size="sm" weight="700" color={mine ? '#fff' : t.colors.text} style={{ flex: 1 }}>{r5(info.kind === 'reel' ? 'r5.ig.reel' : 'r5.ig.post')}</Txt>
          <Txt size="xs" color={mine ? 'rgba(255,255,255,0.75)' : t.colors.textMuted}>instagram.com</Txt>
        </Row>
      </Pressable>
      {open && <InstagramPlayer info={info} onClose={() => setOpen(false)} />}
    </>
  )
}

function InstagramPlayer({ info, onClose }: { info: InstagramCardInfo; onClose: () => void }) {
  const r5 = useR5T()
  const { width, height } = useWindowDimensions()
  const w = Math.min(width - 16, 520)
  const [loading, setLoading] = useState(true)
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center' }} accessibilityLabel={r5('r5.yt.close')}>
        <Pressable onPress={() => {}} style={{ width: w, height: Math.min(height * 0.82, w * 1.75), borderRadius: 16, overflow: 'hidden', backgroundColor: '#000' }}>
          <Row gap={10} style={{ paddingHorizontal: 12, paddingVertical: 10, backgroundColor: '#111' }}>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={r5('r5.yt.close')}><Ionicons name="close" size={24} color="#fff" /></Pressable>
            <Ionicons name="logo-instagram" size={20} color="#fff" />
            <Txt weight="800" color="#fff" style={{ flex: 1 }}>Instagram</Txt>
            <Pressable onPress={() => { void Linking.openURL(info.url).catch(() => {}) }} hitSlop={10} accessibilityRole="button" accessibilityLabel={r5('r5.ig.open')}><Ionicons name="open-outline" size={22} color="#fff" /></Pressable>
          </Row>
          <WebView source={{ uri: info.embed }} onLoadEnd={() => setLoading(false)} allowsInlineMediaPlayback mediaPlaybackRequiresUserAction={false}
            // Only Instagram's own pages load here; anything else opens outside the app.
            originWhitelist={['https://www.instagram.com', 'https://instagram.com']}
            onShouldStartLoadWithRequest={(req) => { const ok = /^https:\/\/([a-z0-9-]+\.)*(instagram\.com|cdninstagram\.com|fbcdn\.net)\//i.test(req.url) || req.url === 'about:blank'; if (!ok && /^https?:\/\//i.test(req.url)) void Linking.openURL(req.url).catch(() => {}); return ok }}
            style={{ flex: 1, backgroundColor: '#000' }} />
          {loading && <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 44, bottom: 0, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color="#fff" /></View>}
        </Pressable>
      </Pressable>
    </Modal>
  )
}
