import { useState } from 'react'
import { View, Image, Pressable, Modal, useWindowDimensions } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useR5T } from '../../core/i18n/extra/r1205'
import { ExiMediaPlayer } from '../exi/media/ExiMediaPlayer'
import { queueFromHandoff } from '../exi/media/mediaModel'
import type { YouTubeCardInfo } from './youtubeCardModel'
import { bubbleCardWidth } from './cardSize'

const YT_RED = '#FF0000'

/** The card under a message with a YouTube link; tap → plays in a window over the chat (✕ closes, ⛶ full screen). */
export function YouTubeCard({ info, mine, onLongPress }: { info: YouTubeCardInfo; mine: boolean; onLongPress?: () => void }) {
  const t = useTheme()
  const r5 = useR5T()
  const [open, setOpen] = useState(false)
  const [thumbFailed, setThumbFailed] = useState(false)
  const fg = mine ? 'rgba(255,255,255,0.95)' : t.colors.text
  const sub = mine ? 'rgba(255,255,255,0.75)' : t.colors.textMuted
  const cardW = bubbleCardWidth(useWindowDimensions().width)
  return (
    <>
      <Pressable onPress={() => setOpen(true)} onLongPress={onLongPress} delayLongPress={250} accessibilityRole="button" accessibilityLabel={`${r5('r5.yt.play')}: ${info.title ?? 'YouTube'}`}
        style={({ pressed }) => [{ borderRadius: 12, overflow: 'hidden', marginBottom: 6, backgroundColor: mine ? 'rgba(255,255,255,0.12)' : t.colors.accentSoft, width: cardW }, pressed && { opacity: 0.85 }]}>
        <Row gap={6} style={{ paddingHorizontal: 10, paddingVertical: 7 }}>
          <View style={{ width: 22, height: 16, borderRadius: 4, backgroundColor: YT_RED, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="play" size={10} color="#fff" /></View>
          <Txt size="sm" weight="800" color={fg}>YouTube</Txt>
        </Row>
        <View style={{ width: cardW, height: Math.round(cardW * 9 / 16), backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }}>
          {!thumbFailed && <Image source={{ uri: info.thumb }} style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }} resizeMode="cover" onError={() => setThumbFailed(true)} />}
          <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="play" size={26} color="#fff" style={{ marginLeft: 3 }} />
          </View>
        </View>
        <View style={{ paddingHorizontal: 10, paddingVertical: 8, gap: 2 }}>
          {!!info.title && <Txt size="sm" weight="700" color={fg} numberOfLines={2}>{info.title}</Txt>}
          <Txt size="xs" color={sub}>youtube.com</Txt>
        </View>
      </Pressable>
      {open && <InChatPlayer info={info} onClose={() => setOpen(false)} />}
    </>
  )
}

function InChatPlayer({ info, onClose }: { info: YouTubeCardInfo; onClose: () => void }) {
  const router = useRouter()
  const r5 = useR5T()
  const { width } = useWindowDimensions()
  const queue = queueFromHandoff('youtube.handoff', { url: info.url, videoId: info.videoId, title: info.title ?? '' })
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center' }} accessibilityLabel={r5('r5.yt.close')}>
        <Pressable onPress={() => {}} style={{ width: Math.min(width - 16, 720), borderRadius: 16, overflow: 'hidden', backgroundColor: '#0B0B0F' }}>
          <Row gap={10} style={{ paddingHorizontal: 12, paddingVertical: 10 }}>
            <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={r5('r5.yt.close')}><Ionicons name="close" size={24} color="#fff" /></Pressable>
            <View style={{ width: 26, height: 18, borderRadius: 4, backgroundColor: YT_RED, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="play" size={11} color="#fff" /></View>
            <Txt weight="800" color="#fff" style={{ flex: 1 }} numberOfLines={1}>{info.title ?? 'YouTube'}</Txt>
            <Pressable onPress={() => { onClose(); router.push({ pathname: '/player', params: { kind: 'youtube', url: info.url, videoId: info.videoId, title: info.title ?? '', query: '' } } as never) }}
              hitSlop={10} accessibilityRole="button" accessibilityLabel={r5('r5.yt.full')}><Ionicons name="expand" size={22} color="#fff" /></Pressable>
          </Row>
          {queue ? <ExiMediaPlayer queue={queue} autoStart large /> : null}
        </Pressable>
      </Pressable>
    </Modal>
  )
}
