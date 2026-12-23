import { useCallback, useEffect, useMemo, useState } from 'react'
import { optionsAlert } from '../../ui/OptionsAlert'
import { View, FlatList, Pressable, Alert } from 'react-native'
import { useRouter, useLocalSearchParams } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Divider } from '../../ui/components'
import { PeerAvatar } from '../../ui/PhotoAvatar'
import { useTheme, FEATURE } from '../../ui/theme'
import { useContacts, useMe } from '../../hooks/useMe'
import { useAuthStore } from '../../core/auth/authStore'
import { useR8T } from '../../core/i18n/extra/round8chat'
import { selfChatLabel } from '../../features/chat/round8Model'
import { usedByLabel } from '../../features/chat/storageUsage'
import { groupsApi } from '../../modules/groups'
import { useMessageStore } from '../../features/chat/messageStore'
import { allUsage, totals, clearConversationMedia, fmtBytes, type ConversationUsage } from '../../features/chat/storageUsage'
import { useT } from '../../core/i18n'

/**
 * Settings → Storage: how much of the phone each chat and group uses (media on disk + messages),
 * largest first, with per-chat "clear media" / "clear chat". Opened from Settings and from the
 * "Storage used" row on a contact / group info screen (`focus` scrolls to that chat).
 */
export default function StorageScreen() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const { focus } = useLocalSearchParams<{ focus?: string }>()
  const { byId } = useContacts()
  const groups = useQuery({ queryKey: ['groups'], queryFn: async () => (await groupsApi.mine(0, 100)).items, staleTime: 60_000 })
  const byConversation = useMessageStore((s) => s.byConversation)
  const clearConversation = useMessageStore((s) => s.clearConversation)
  const [tick, setTick] = useState(0)

  const list = useMemo(() => allUsage(), [byConversation, tick]) // eslint-disable-line react-hooks/exhaustive-deps
  const sum = useMemo(() => totals(list), [list])
  const max = list[0]?.bytes || 1

  const myId = useAuthStore((s) => s.userId)
  const me = useMe()
  const r8 = useR8T()
  const nameOf = useCallback((u: ConversationUsage) => {
    if (u.kind === 'group') return groups.data?.find((g) => g.id === u.peerId)?.name ?? tr('storage.group')
    // Phone, 2 Dec: your own chat was listed as "ExiWave user".
    if (u.peerId === myId) return selfChatLabel(me.data?.displayName, r8('r8.self.you'))
    const c = byId.get(u.peerId)
    return c?.alias || c?.displayName || tr('storage.user')
  }, [byId, groups.data, tr, myId, me.data?.displayName, r8])

  useEffect(() => {
    if (focus && list.some((u) => u.key === focus)) { /* row is highlighted below */ }
  }, [focus, list])

  function actions(u: ConversationUsage) {
    const name = nameOf(u)
    optionsAlert(name, `${fmtBytes(u.mediaBytes)} ${tr('storage.media')} · ${u.messages} ${tr('storage.messages')}`, [
      { text: tr('storage.openChat'), onPress: () => router.push({ pathname: '/chat/[id]', params: { id: u.peerId, kind: u.kind } }) },
      { text: `${tr('storage.clearMedia')} (${fmtBytes(u.mediaBytes)})`, onPress: () => {
        if (!u.mediaFiles) return
        Alert.alert(tr('storage.clearMedia'), tr('storage.clearMediaConfirm').replace('{name}', name), [
          { text: tr('common.cancel'), style: 'cancel' },
          { text: tr('common.delete'), style: 'destructive', onPress: () => { clearConversationMedia(u.key); setTick((x) => x + 1) } }
        ])
      } },
      { text: tr('storage.clearChat'), style: 'destructive', onPress: () => {
        Alert.alert(tr('storage.clearChat'), tr('storage.clearChatConfirm').replace('{name}', name), [
          { text: tr('common.cancel'), style: 'cancel' },
          { text: tr('common.delete'), style: 'destructive', onPress: () => { clearConversationMedia(u.key); void clearConversation(u.key).then(() => setTick((x) => x + 1)) } }
        ])
      } },
      { text: tr('common.cancel'), style: 'cancel' }
    ])
  }

  const otherBytes = Math.max(0, sum.storeBytes - sum.mediaBytes)

  return (
    <Screen>
      <Header title={tr('storage.title')} onBack={() => router.back()} />
      <FlatList
        data={list}
        keyExtractor={(u) => u.key}
        contentContainerStyle={{ padding: t.spacing.lg, paddingBottom: 60, gap: 6 }}
        ListHeaderComponent={
          <Card style={{ gap: 12, marginBottom: 12 }}>
            <Row gap={12}>
              <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: FEATURE.chats, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="server-outline" size={22} color="#fff" />
              </View>
              <View style={{ flex: 1 }}>
                <Txt weight="800" size="xl">{fmtBytes(sum.bytes + otherBytes)}</Txt>
                <Txt size="sm" muted>{usedByLabel(sum.chats, tr('storage.usedBy'), tr('storage.usedByOne'))}</Txt>
              </View>
            </Row>
            {/* Stacked bar: media / messages / other */}
            <View style={{ height: 10, borderRadius: 5, overflow: 'hidden', flexDirection: 'row', backgroundColor: t.colors.surfaceAlt }}>
              <View style={{ flex: Math.max(sum.mediaBytes, 1), backgroundColor: FEATURE.chats }} />
              <View style={{ flex: Math.max(sum.textBytes, 1), backgroundColor: FEATURE.calls }} />
              {otherBytes > 0 && <View style={{ flex: otherBytes, backgroundColor: t.colors.textFaint }} />}
            </View>
            <Row gap={14} style={{ flexWrap: 'wrap' }}>
              <Legend color={FEATURE.chats} label={`${tr('storage.media')} ${fmtBytes(sum.mediaBytes)}`} />
              <Legend color={FEATURE.calls} label={`${tr('storage.messages')} ${fmtBytes(sum.textBytes)}`} />
              {otherBytes > 0 && <Legend color={t.colors.textFaint} label={`${tr('storage.other')} ${fmtBytes(otherBytes)}`} />}
            </Row>
            <Divider />
            <Txt size="xs" faint>{tr('storage.hint')}</Txt>
          </Card>
        }
        renderItem={({ item: u }) => {
          const name = nameOf(u)
          const focused = focus === u.key
          return (
            <Pressable onPress={() => actions(u)} style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 8, borderRadius: 12, backgroundColor: focused ? t.colors.surfaceAlt : undefined }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
              <PeerAvatar name={name} id={u.peerId} size={44} />
              <View style={{ flex: 1, gap: 4 }}>
                <Row>
                  <Txt weight="600" numberOfLines={1} style={{ flex: 1 }}>{name}</Txt>
                  <Txt weight="700">{fmtBytes(u.bytes)}</Txt>
                </Row>
                <View style={{ height: 5, borderRadius: 3, backgroundColor: t.colors.surfaceAlt, overflow: 'hidden' }}>
                  <View style={{ width: `${Math.max(2, Math.round((u.bytes / max) * 100))}%`, height: '100%', backgroundColor: u.kind === 'group' ? FEATURE.calls : FEATURE.chats }} />
                </View>
                <Txt size="xs" muted>{u.messages} {tr('storage.messages')} · {u.mediaFiles} {tr('storage.files')} ({fmtBytes(u.mediaBytes)})</Txt>
              </View>
              <Ionicons name="chevron-forward" size={18} color={t.colors.textFaint} />
            </Pressable>
          )
        }}
        ListEmptyComponent={<View style={{ padding: 40, alignItems: 'center' }}><Txt muted>{tr('storage.empty')}</Txt></View>}
      />
    </Screen>
  )
}

function Legend({ color, label }: { color: string; label: string }) {
  return <Row gap={6}><View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: color }} /><Txt size="xs" muted>{label}</Txt></Row>
}
