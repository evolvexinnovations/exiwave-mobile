import { useMemo } from 'react'
import { View, FlatList, Pressable, Image } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useQuery } from '@tanstack/react-query'
import { Screen, Txt, Header, Row, Empty } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useT } from '../../core/i18n'
import { useAuthStore } from '../../core/auth/authStore'
import { statusApi } from '../../modules/status'
import { fromMine, useStatusMedia, type StoryItem } from '../../features/status/model'
import { shortDate, clockTime } from '../../shared/time'
import { useT28 } from '../../core/i18n/extra/tester1228'

/**
 * 28 Dec (tester row 19): My Status opens this list — each update I posted with its thumbnail, when and how many
 * saw it; tapping one opens that update. (The My Status card on the Status screen stays as it is.)
 */
export default function MyStatusList() {
  const t = useTheme()
  const tr = useT()
  const t28 = useT28()
  const router = useRouter()
  const myId = useAuthStore((s) => s.userId) ?? ''
  const mine = useQuery({ queryKey: ['status', 'mine'], queryFn: statusApi.mine })
  const items = useMemo(() => [...fromMine(mine.data ?? [], myId)].reverse(), [mine.data, myId]) // newest first
  return (
    <Screen>
      <Header title={tr('status.my')} onBack={() => router.back()} />
      <FlatList
        data={items}
        keyExtractor={(s) => s.id}
        contentContainerStyle={{ padding: t.spacing.lg, gap: 10 }}
        ListEmptyComponent={mine.isLoading ? null : <Empty icon="images-outline" title={t28('t28.my.none')} />}
        renderItem={({ item }) => (
          <Pressable onPress={() => router.push({ pathname: '/status/view', params: { author: 'me', statusId: item.id } })} accessibilityRole="button"
            style={({ pressed }) => [{ padding: 10, borderRadius: 16, backgroundColor: t.colors.glassCard, borderWidth: 1, borderColor: t.colors.border }, pressed && { opacity: 0.75 }]}>
            <Row gap={12}>
              <Thumb s={item} />
              <View style={{ flex: 1, gap: 3 }}>
                <Txt weight="700" numberOfLines={1}>{label(item, t28)}</Txt>
                <Txt size="sm" muted>{shortDate(item.createdAt)} · {clockTime(item.createdAt)}</Txt>
              </View>
              <Row gap={4}>
                <Ionicons name="eye-outline" size={16} color={t.colors.textMuted} />
                <Txt size="sm" muted>{item.viewCount ?? 0}</Txt>
              </Row>
              <Ionicons name="chevron-forward" size={18} color={t.colors.textMuted} />
            </Row>
          </Pressable>
        )}
      />
    </Screen>
  )
}

function label(s: StoryItem, t28: ReturnType<typeof useT28>): string {
  const k = s.body?.kind ?? 'text'
  if (s.body?.text?.trim()) return s.body.text.trim().split('\n')[0]
  return k === 'image' ? t28('t28.preview.photo') : k === 'video' ? t28('t28.preview.video') : k === 'voice' ? t28('t28.preview.voice') : t28('t28.my.text')
}

/** Small square: the photo (or a video frame placeholder), or the text on its colour. */
function Thumb({ s }: { s: StoryItem }) {
  const k = s.body?.kind ?? 'text'
  const media = useStatusMedia(k === 'image' ? s.body : null)
  const box = { width: 56, height: 56, borderRadius: 12, overflow: 'hidden' as const, alignItems: 'center' as const, justifyContent: 'center' as const }
  if (k === 'image') return <View style={[box, { backgroundColor: '#222' }]}>{media.uri ? <Image source={{ uri: media.uri }} style={{ width: 56, height: 56 }} /> : <Ionicons name="image-outline" size={22} color="#fff" />}</View>
  if (k === 'video') return <View style={[box, { backgroundColor: '#222' }]}><Ionicons name="videocam" size={22} color="#fff" /></View>
  if (k === 'voice') return <View style={[box, { backgroundColor: s.body?.bg ?? '#7C3AED' }]}><Ionicons name="mic" size={22} color="#fff" /></View>
  return <View style={[box, { backgroundColor: s.body?.bg ?? '#7C3AED', padding: 4 }]}><Txt size="xs" weight="800" color="#fff" numberOfLines={3} style={{ textAlign: 'center' }}>{s.body?.text ?? ''}</Txt></View>
}
