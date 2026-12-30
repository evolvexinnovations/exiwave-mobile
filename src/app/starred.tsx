import { useMemo } from 'react'
import { useR5T } from '../core/i18n/extra/r1205'
import { FlatList, Pressable, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuthStore } from '../core/auth/authStore'
import { isSelfChatKey } from '../features/chat/selfTicks'
import { Screen, Txt, Row, Header, Empty } from '../ui/components'
import { useTheme } from '../ui/theme'
import { useT } from '../core/i18n'
import { useParT } from '../core/i18n/extra/parity'
import { useChatExtras } from '../features/chat/chatExtras'
import { useMessageStore, describeMessage, type ChatMessage } from '../features/chat/messageStore'
import { useContacts } from '../hooks/useMe'
import { groupsApi } from '../modules/groups'
import { shortDate, clockTime } from '../shared/time'
import { plainText } from '../features/chat/formatting'

/**
 * Starred messages (WhatsApp: Settings → Starred / chat menu → Starred messages). With `?key=` it lists
 * one chat's stars; without, every chat's. Tap to open the message in its chat; long-press to unstar.
 */
export default function StarredMessages() {
  const t = useTheme()
  const tr = useT()
  const par = useParT()
  const router = useRouter()
  // 5 Dec: ?kept=1 (Contact info → Kept messages): the messages kept in a disappearing chat, same list.
  const { key: only, kept } = useLocalSearchParams<{ key?: string; kept?: string }>()
  const keptMode = kept === '1'
  const r5 = useR5T()
  const starred = useChatExtras((s) => s.starred)
  const toggleStar = useChatExtras((s) => s.toggleStar)
  const byConversation = useMessageStore((s) => s.byConversation)
  const { byId } = useContacts()
  const groups = useQuery({ queryKey: ['groups'], queryFn: async () => (await groupsApi.mine(0, 100)).items, staleTime: 60_000 })

  const rows = useMemo(() => {
    const out: { key: string; msg: ChatMessage }[] = []
    if (keptMode) {
      for (const [key, list] of Object.entries(byConversation)) {
        if (only && key !== only) continue
        for (const m of list) if (m.kept && !m.deleted) out.push({ key, msg: m })
      }
      return out.sort((a, b) => b.msg.sentAt.localeCompare(a.msg.sentAt))
    }
    for (const [key, ids] of Object.entries(starred)) {
      if (only && key !== only) continue
      const list = byConversation[key] ?? []
      for (const id of ids) { const m = list.find((x) => x.id === id && !x.deleted); if (m) out.push({ key, msg: m }) }
    }
    return out.sort((a, b) => b.msg.sentAt.localeCompare(a.msg.sentAt))
  }, [starred, byConversation, only, keptMode])

  const myId = useAuthStore((st) => st.userId)
  const qc = useQueryClient()
  const chatName = (key: string) => {
    const [kind, id] = key.split(':')
    if (kind === 'group') return groups.data?.find((g) => g.id === id)?.name ?? tr('group.default')
    // 2 Dec: "Message yourself" is "You", and an unsaved number shows its number (was "ExiWave user").
    if (isSelfChatKey(key, myId)) return tr('common.you')
    return byId.get(id)?.alias || byId.get(id)?.displayName || qc.getQueryData<{ phoneNumber?: string }>(['profile', id])?.phoneNumber || tr('common.exiUser')
  }
  const senderName = (key: string, m: ChatMessage) => m.fromMe ? tr('common.you') : key.startsWith('group:') ? (byId.get(m.senderId)?.alias || byId.get(m.senderId)?.displayName || tr('common.exiUser')) : chatName(key)

  return (
    <Screen>
      <Header title={keptMode ? r5('r5.ci.kept') : par('par.starred')} onBack={() => router.back()} />
      <FlatList
        data={rows}
        keyExtractor={(r) => `${r.key}:${r.msg.id}`}
        contentContainerStyle={rows.length === 0 ? { flex: 1 } : { paddingHorizontal: t.spacing.lg, paddingBottom: 24 }}
        renderItem={({ item }) => {
          const [kind, id] = item.key.split(':')
          const preview = describeMessage(item.msg, { deleted: tr('chat.deletedMsg'), undecryptable: tr('chat.undecryptablePreview'), attachment: tr('chat.attachment') })
          return (
            <Pressable onPress={() => router.push({ pathname: '/chat/[id]', params: { id, kind, msg: item.msg.id } } as never)}
              onLongPress={keptMode ? undefined : () => toggleStar(item.key, item.msg.id)} accessibilityRole="button" accessibilityHint={par('par.unstar')}
              style={({ pressed }) => [{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: t.colors.border }, pressed && { opacity: 0.6 }]}>
              <Row gap={6}>
                <Txt size="sm" weight="700" numberOfLines={1} style={{ flexShrink: 1 }}>{senderName(item.key, item.msg)}</Txt>
                {(item.key.startsWith('group:') || item.msg.fromMe) && <><Ionicons name="caret-forward" size={10} color={t.colors.textFaint} /><Txt size="sm" muted numberOfLines={1} style={{ flexShrink: 1 }}>{chatName(item.key)}</Txt></>}
                <View style={{ flex: 1 }} />
                <Txt size="xs" faint>{shortDate(item.msg.sentAt)}</Txt>
              </Row>
              <Row gap={6} style={{ marginTop: 4 }}>
                <Txt numberOfLines={3} style={{ flex: 1 }}>{plainText(preview)}</Txt>
                <Ionicons name={keptMode ? 'bookmark' : 'star'} size={12} color={t.colors.textFaint} />
                <Txt size="xs" faint>{clockTime(item.msg.sentAt)}</Txt>
              </Row>
            </Pressable>
          )
        }}
        ListEmptyComponent={keptMode ? <Empty icon="bookmark-outline" title={r5('r5.ci.kept')} message={r5('r5.ci.keptEmpty')} /> : <Empty icon="star-outline" title={par('par.starred')} message={par('par.starredEmpty')} />}
      />
    </Screen>
  )
}
