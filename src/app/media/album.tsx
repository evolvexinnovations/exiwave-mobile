import { useMemo, useRef } from 'react'
import { View, FlatList, Pressable, Image, ActivityIndicator, useWindowDimensions } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Header } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useMessageStore, type ChatMessage } from '../../features/chat/messageStore'
import { useTransferMedia, formatDuration } from '../../features/chat/attachments'
import { albumKindOf, albumLabelOf, type AlbumItemKind } from '../../features/chat/albumModel'
import { useT28 } from '../../core/i18n/extra/tester1228'

/**
 * 28 Dec (tester row 31): an album opened from the chat — every photo / GIF / video of it, in the order it was sent
 * (WhatsApp's album page). Tap one to see it full screen.
 */
export default function AlbumScreen() {
  const t = useTheme()
  const t28 = useT28()
  const router = useRouter()
  const { ck, ids, index, who } = useLocalSearchParams<{ ck: string; ids: string; index?: string; who?: string }>()
  const idList = useMemo<string[]>(() => { try { const v = JSON.parse(ids ?? '[]'); return Array.isArray(v) ? v.map(String) : [] } catch { return [] } }, [ids])
  const all = useMessageStore((s) => (ck ? s.byConversation[ck] : undefined))
  const items = useMemo(() => {
    const byId = new Map((all ?? []).map((m) => [m.id, m] as const))
    return idList.map((id) => byId.get(id)).filter((m): m is ChatMessage => !!m && !m.deleted)
  }, [all, idList])
  const kinds = items.map((m) => albumKindOf(m, true)).filter((k): k is AlbumItemKind => !!k)
  const title = t28(`t28.album.${albumLabelOf(kinds)}` as never, { n: items.length })
  const list = useRef<FlatList<ChatMessage>>(null)
  const start = Math.max(0, Math.min(items.length - 1, Number(index ?? 0) || 0))
  const scrolled = useRef(false)

  return (
    <Screen>
      <Header title={who ? `${who} · ${title}` : title} onBack={() => router.back()} />
      <FlatList
        ref={list}
        data={items}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ padding: t.spacing.md, gap: t.spacing.md }}
        onLayout={() => { if (!scrolled.current && start > 0) { scrolled.current = true; list.current?.scrollToIndex({ index: start, animated: false }) } }}
        onScrollToIndexFailed={(info) => { setTimeout(() => list.current?.scrollToIndex({ index: info.index, animated: false }), 200) }}
        renderItem={({ item }) => <AlbumItem msg={item} who={who} ids={ids} />}
      />
    </Screen>
  )
}

function AlbumItem({ msg, who, ids }: { msg: ChatMessage; who?: string; ids?: string }) {
  const t = useTheme()
  const router = useRouter()
  const { width } = useWindowDimensions()
  const b = msg.body
  const { uri, loading, error, needsTap, download } = useTransferMedia(b.transferId, b.mimeType, msg.localUri, b.fileName, msg.conversationKey)
  const isVideo = (b.mimeType ?? '').startsWith('video/')
  const w = width - 32
  const ratio = b.width && b.height ? Math.max(0.6, Math.min(1.8, b.width / b.height)) : 1
  // The same viewer the chat opens (with this message, for Save / Forward / ⋮).
  const open = () => {
    if (uri) router.push({ pathname: '/viewer', params: { uri, mime: b.mimeType ?? '', name: b.fileName ?? '', tid: b.transferId ?? '', fname: b.fileName ?? '', ck: msg.conversationKey, mid: msg.id, who: who ?? '', ids: ids ?? '' } })
    else if (needsTap) download()
  }
  return (
    <Pressable collapsable={false} onPress={open} accessibilityRole="imagebutton"
      style={{ width: w, height: w / ratio, borderRadius: 14, overflow: 'hidden', backgroundColor: isVideo ? '#111' : t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
      {uri && !error && !isVideo ? <Image source={{ uri }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} resizeMode="cover" /> : null}
      {isVideo && (
        <View style={{ alignItems: 'center', gap: 8 }}>
          <View style={{ width: 58, height: 58, borderRadius: 29, backgroundColor: 'rgba(255,255,255,0.9)', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="play" size={30} color="#111" style={{ marginLeft: 3 }} /></View>
          {!!b.durationMs && <Txt size="xs" weight="600" color="#fff">{formatDuration(b.durationMs)}</Txt>}
        </View>
      )}
      {!uri && loading && !isVideo ? <ActivityIndicator color={t.colors.textMuted} /> : null}
      {needsTap && !uri ? <Ionicons name="download-outline" size={30} color={t.colors.textMuted} /> : null}
      {error && !isVideo ? <Ionicons name="image-outline" size={34} color={t.colors.textFaint} /> : null}
    </Pressable>
  )
}
