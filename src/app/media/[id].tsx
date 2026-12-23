import { useMemo, useState } from 'react'
import { View, FlatList, Pressable, Image, Linking, ActivityIndicator } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Header, Empty } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { useMessageStore, directKey, groupKey, type ChatMessage } from '../../features/chat/messageStore'
import { useTransferMedia, openStoredAttachment, isImageMime, humanSize, formatDuration } from '../../features/chat/attachments'
import { shortDate } from '../../shared/time'
import { useT, type StringKey } from '../../core/i18n'

type Tab = 'media' | 'docs' | 'audio' | 'links'
const URL_RE = /(https?:\/\/[^\s]+)/i

function firstUrl(text?: string): string | null {
  if (!text) return null
  const m = text.match(URL_RE)
  return m ? m[0] : null
}

export default function MediaGallery() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const { id, kind } = useLocalSearchParams<{ id: string; kind: 'direct' | 'group' }>()
  const key = kind === 'group' ? groupKey(id!) : directKey(id!)
  const messages = useMessageStore((s) => s.messagesFor(key))
  const [tab, setTab] = useState<Tab>('media')

  const { media, docs, audio, links } = useMemo(() => {
    const media: ChatMessage[] = [], docs: ChatMessage[] = [], audio: ChatMessage[] = [], links: ChatMessage[] = []
    for (const m of [...messages].reverse()) {
      if (m.deleted || m.body.viewOnce) continue
      const mime = m.body.mimeType
      if (m.body.transferId && mime) {
        if (isImageMime(mime) || mime.startsWith('video/')) media.push(m)
        else if (mime.startsWith('audio/')) audio.push(m)
        else docs.push(m)
      } else if (firstUrl(m.body.text)) {
        links.push(m)
      }
    }
    return { media, docs, audio, links }
  }, [messages])

  const counts: Record<Tab, number> = { media: media.length, docs: docs.length, audio: audio.length, links: links.length }
  const TABS: { key: Tab; label: StringKey; empty: StringKey; icon: keyof typeof Ionicons.glyphMap }[] = [
    { key: 'media', label: 'media.tab.media', empty: 'media.empty.media', icon: 'images' },
    { key: 'docs', label: 'media.tab.docs', empty: 'media.empty.docs', icon: 'document-text' },
    { key: 'audio', label: 'media.tab.audio', empty: 'media.empty.audio', icon: 'musical-notes' },
    { key: 'links', label: 'media.tab.links', empty: 'media.empty.links', icon: 'link' }
  ]
  const emptyLabel = tr(TABS.find((tb) => tb.key === tab)?.empty ?? 'media.empty.media')

  return (
    <Screen>
      <Header title={tr('chat.menu.media')} onBack={() => router.back()} />
      <Row style={{ paddingHorizontal: t.spacing.lg, paddingVertical: t.spacing.sm, gap: t.spacing.sm }}>
        {TABS.map((tb) => (
          <Pressable key={tb.key} onPress={() => setTab(tb.key)} style={{ flex: 1, paddingVertical: 8, borderRadius: 12, backgroundColor: tab === tb.key ? FEATURE.chats : t.colors.surface, alignItems: 'center', borderWidth: tab === tb.key ? 0 : 0.5, borderColor: t.colors.border }}>
            <Txt size="sm" weight="700" color={tab === tb.key ? '#fff' : t.colors.textMuted}>{tr(tb.label)}</Txt>
            <Txt size="xs" color={tab === tb.key ? 'rgba(255,255,255,0.85)' : t.colors.textFaint}>{counts[tb.key]}</Txt>
          </Pressable>
        ))}
      </Row>

      {tab === 'media' ? (
        <FlatList
          key="grid"
          data={media}
          numColumns={3}
          keyExtractor={(m) => m.id}
          contentContainerStyle={{ padding: 2 }}
          renderItem={({ item }) => <MediaTile msg={item} />}
          ListEmptyComponent={<GalleryEmpty icon="images-outline" label={emptyLabel} />}
        />
      ) : (
        <FlatList
          key="list"
          data={tab === 'docs' ? docs : tab === 'audio' ? audio : links}
          keyExtractor={(m) => m.id}
          renderItem={({ item }) => tab === 'links' ? <LinkRow msg={item} /> : <FileRow msg={item} audio={tab === 'audio'} />}
          ListEmptyComponent={<GalleryEmpty icon={tab === 'docs' ? 'document-outline' : tab === 'audio' ? 'musical-note-outline' : 'link-outline'} label={emptyLabel} />}
        />
      )}
    </Screen>
  )
}

function MediaTile({ msg }: { msg: ChatMessage }) {
  const t = useTheme()
  const b = msg.body
  const isVideo = !!b.mimeType?.startsWith('video/')
  const { uri, loading } = useTransferMedia(b.transferId, b.mimeType, msg.localUri, b.fileName, msg.conversationKey)
  return (
    <Pressable onPress={() => openStoredAttachment(b.transferId, b.fileName, b.mimeType)} style={{ flex: 1 / 3, aspectRatio: 1, margin: 2, backgroundColor: t.colors.surfaceAlt, borderRadius: 4, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
      {uri ? <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" /> : loading ? <ActivityIndicator color={t.colors.textMuted} /> : <Ionicons name="image-outline" size={28} color={t.colors.textFaint} />}
      {!!b.sticker && (
        <View style={{ position: 'absolute', left: 6, bottom: 6, width: 22, height: 22, borderRadius: 7, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="happy" size={15} color="#475569" />
        </View>
      )}
      {isVideo && (
        <View style={{ position: 'absolute', width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="play" size={18} color="#fff" style={{ marginLeft: 2 }} />
        </View>
      )}
    </Pressable>
  )
}

function FileRow({ msg, audio }: { msg: ChatMessage; audio: boolean }) {
  const t = useTheme()
  const tr = useT()
  const b = msg.body
  const icon: keyof typeof Ionicons.glyphMap = audio ? 'musical-notes' : b.mimeType === 'application/pdf' ? 'document-text' : 'document'
  const meta = audio ? formatDuration(b.durationMs) : humanSize(b.size)
  return (
    <Pressable onPress={() => openStoredAttachment(b.transferId, b.fileName, b.mimeType)} style={({ pressed }) => [{ paddingHorizontal: t.spacing.lg, paddingVertical: 12 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Row gap={12}>
        <View style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={icon} size={22} color={FEATURE.chats} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt weight="600" numberOfLines={1}>{audio ? tr('media.voice') : b.fileName || tr('media.file')}</Txt>
          <Txt size="xs" muted>{[meta, shortDate(msg.sentAt)].filter(Boolean).join(' · ')}</Txt>
        </View>
        <Ionicons name="open-outline" size={18} color={t.colors.textMuted} />
      </Row>
    </Pressable>
  )
}

function LinkRow({ msg }: { msg: ChatMessage }) {
  const t = useTheme()
  const url = firstUrl(msg.body.text) ?? ''
  return (
    <Pressable onPress={() => url && Linking.openURL(url)} style={({ pressed }) => [{ paddingHorizontal: t.spacing.lg, paddingVertical: 12 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Row gap={12}>
        <View style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="link" size={20} color={FEATURE.chats} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt weight="600" numberOfLines={1} color={FEATURE.chats}>{url}</Txt>
          <Txt size="xs" muted numberOfLines={1}>{shortDate(msg.sentAt)}{msg.body.text && msg.body.text !== url ? ` · ${msg.body.text}` : ''}</Txt>
        </View>
      </Row>
    </Pressable>
  )
}

function GalleryEmpty({ icon, label }: { icon: keyof typeof Ionicons.glyphMap; label: string }) {
  const tr = useT()
  return <View style={{ height: 400 }}><Empty icon={icon} title={label} message={tr('media.emptyHint')} /></View>
}
