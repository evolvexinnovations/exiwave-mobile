import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { View, Pressable, Alert, SectionList, TextInput, Image, ScrollView, Platform, ToastAndroid, ActivityIndicator } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useQuery } from '@tanstack/react-query'
import { Screen, Txt, Avatar, IconButton } from '../ui/components'
import { useTheme } from '../ui/theme'
import { errorMessage } from '../shared/errors'
import { useT } from '../core/i18n'
import { useRMiscT } from '../core/i18n/extra/r1116Misc'
import { useR5T } from '../core/i18n/extra/r1205'
import { useR8T } from '../core/i18n/extra/round8chat'
import { getPendingShare, setPendingShare, subscribePendingShare, type IncomingShare } from '../features/share/shareModel'
import { sendShareToChats, sendShareToStatus } from '../features/share/shareSend'
import { sendToSections, activityOf, statusPartsOf } from '../features/share/sendToModel'
import { forwardTargets } from '../features/chat/forwardModel'
import type { ForwardTarget } from '../features/chat/parityUi'
import { useContacts } from '../hooks/useMe'
import { useAuthStore } from '../core/auth/authStore'
import { useMessageStore } from '../features/chat/messageStore'
import { groupsApi } from '../modules/groups'

/**
 * "Send to…" (Android share sheet → ExiWave). 5 Dec (owner, WhatsApp screenshot): straight to the list — My status
 * first, then Frequently contacted, Recent chats, and everyone else; tap to pick (several), the green button sends.
 * Everything goes end-to-end encrypted, as normal messages / statuses.
 */
const MAX_CHATS = 5
type Row = { kind: 'status' } | { kind: 'chat'; t: ForwardTarget }

export default function ShareTo() {
  const t = useTheme()
  const tr = useT()
  const rm = useRMiscT()
  const r5 = useR5T()
  const r8 = useR8T()
  const router = useRouter()
  const share = useSyncExternalStore(subscribePendingShare, getPendingShare, getPendingShare)
  const myId = useAuthStore((s) => s.userId)
  const { contacts } = useContacts()
  const groups = useQuery({ queryKey: ['groups'], queryFn: async () => (await groupsApi.mine(0, 100)).items, staleTime: 60_000 })
  const byConversation = useMessageStore((s) => s.byConversation)
  const [query, setQuery] = useState<string | null>(null)
  const [picked, setPicked] = useState<ForwardTarget[]>([])
  const [toStatus, setToStatus] = useState(false)
  const [busy, setBusy] = useState(false)
  // Leaving drops an unsent share (the copies in the cache are cleaned up natively after a day).
  useEffect(() => () => setPendingShare(null), [])
  const leave = () => { if (router.canGoBack()) router.back(); else router.replace('/(tabs)') }

  const targets = useMemo(() => forwardTargets({
    myId, selfName: r8('r8.self.hint'),
    groups: (groups.data ?? []).map((g) => ({ id: g.id, name: g.name })),
    contacts: contacts.map((c) => ({ userId: c.userId, blocked: !!c.blocked, name: c.alias || c.displayName || tr('common.exiUser') })),
  }), [contacts, groups.data, myId, r8, tr])
  // eslint-disable-next-line react-hooks/purity -- "now" only buckets the last 30 days; a stale value is harmless
  const now = useMemo(() => Date.now(), [byConversation])
  const sections = useMemo(() => sendToSections(targets, activityOf(byConversation, now), query ?? ''), [targets, byConversation, now, query])
  const status = share ? statusPartsOf(share.files, share.text) : { media: 0, text: false }
  const canStatus = !query && (status.media > 0 || status.text)

  const list: { key: string; title: string; data: Row[] }[] = [
    ...(canStatus ? [{ key: 'st', title: '', data: [{ kind: 'status' } as Row] }] : []),
    ...(sections.frequent.length ? [{ key: 'fr', title: r5('r5.st.frequent'), data: sections.frequent.map((x) => ({ kind: 'chat', t: x }) as Row) }] : []),
    ...(sections.recent.length ? [{ key: 're', title: r5('r5.st.recent'), data: sections.recent.map((x) => ({ kind: 'chat', t: x }) as Row) }] : []),
    ...(sections.others.length ? [{ key: 'ot', title: query ? '' : r5('r5.st.others'), data: sections.others.map((x) => ({ kind: 'chat', t: x }) as Row) }] : []),
  ]
  const isOn = (x: ForwardTarget) => picked.some((p) => p.kind === x.kind && p.id === x.id)
  const toggle = (x: ForwardTarget) => setPicked((p) => {
    if (isOn(x)) return p.filter((y) => !(y.kind === x.kind && y.id === x.id))
    if (p.length >= MAX_CHATS) { Alert.alert(r5('r5.st.limit', { max: MAX_CHATS })); return p }
    return [...p, x]
  })

  async function send(s: IncomingShare) {
    setBusy(true)
    try {
      const st = toStatus ? await sendShareToStatus(s) : { posted: 0, failed: 0 }
      const ch = picked.length ? await sendShareToChats(s, picked) : { skipped: 0, failed: 0 }
      setPendingShare(null)
      const problems = st.failed + ch.failed + ch.skipped
      if (problems > 0) Alert.alert(rm('rmisc.share.skipped').replace('{n}', String(problems)))
      else if (st.posted > 0 && Platform.OS === 'android') ToastAndroid.show(r5('r5.st.posted'), ToastAndroid.SHORT)
      if (picked.length === 1 && !toStatus) router.replace({ pathname: '/chat/[id]', params: { id: picked[0].id, kind: picked[0].kind } })
      else leave()
    } catch (e) { Alert.alert(rm('rmisc.share.failed'), errorMessage(e, tr('common.tryAgainLater'))) }
    finally { setBusy(false) }
  }

  const nothing = !share || (share.files.length === 0 && !share.text)
  const chosen = [...(toStatus ? [r5('r5.st.myStatus')] : []), ...picked.map((p) => p.name)]
  const check = (on: boolean) => <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={on ? '#22C55E' : t.colors.textFaint} />

  return (
    <Screen edges={['top', 'bottom']}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 8, gap: 4 }}>
        <IconButton name="arrow-back" onPress={() => { if (query !== null) { setQuery(null); return } setPendingShare(null); leave() }} label={tr('common.back')} />
        {query === null
          ? <Txt size="xl" weight="700" style={{ flex: 1 }}>{r5('r5.st.title')}</Txt>
          : <TextInput autoFocus value={query} onChangeText={setQuery} placeholder={r5('r5.st.search')} placeholderTextColor={t.colors.textFaint} accessibilityLabel={r5('r5.st.search')}
              style={{ flex: 1, color: t.colors.text, fontSize: t.font.lg, paddingVertical: 6 }} />}
        {query === null && <IconButton name="search" onPress={() => setQuery('')} label={r5('r5.st.search')} />}
      </View>
      {/* What is being shared (small previews). */}
      {!!share && share.files.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 8, paddingBottom: 8 }} style={{ flexGrow: 0 }}>
          {share.files.map((f) => f.mime.startsWith('image/')
            ? <Image key={f.uri} source={{ uri: f.uri }} style={{ width: 56, height: 56, borderRadius: 10, backgroundColor: t.colors.surface }} accessibilityLabel={f.name} />
            : <View key={f.uri} style={{ width: 56, height: 56, borderRadius: 10, backgroundColor: t.colors.surface, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel={f.name}>
                <Ionicons name={f.mime.startsWith('video/') ? 'videocam' : f.mime.startsWith('audio/') ? 'musical-notes' : 'document'} size={24} color={t.colors.textMuted} />
              </View>)}
        </ScrollView>
      )}
      {nothing ? (
        <View style={{ padding: 24 }}><Txt muted>{rm('rmisc.share.nothing')}</Txt></View>
      ) : (
        <SectionList
          sections={list}
          keyExtractor={(r) => (r.kind === 'status' ? 'status' : `${r.t.kind}:${r.t.id}`)}
          stickySectionHeadersEnabled={false}
          keyboardShouldPersistTaps="handled"
          renderSectionHeader={({ section }) => (section.title ? <Txt size="sm" weight="700" muted style={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 }}>{section.title}</Txt> : null)}
          renderItem={({ item }) => item.kind === 'status' ? (
            <Pressable onPress={() => setToStatus((v) => !v)} accessibilityRole="checkbox" accessibilityState={{ checked: toStatus }} accessibilityLabel={r5('r5.st.myStatus')}
              style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 10 }, pressed && { opacity: 0.6 }]}>
              <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: '#22C55E', alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="aperture" size={26} color="#fff" />
              </View>
              <View style={{ flex: 1 }}>
                <Txt weight="700" size="lg">{r5('r5.st.myStatus')}</Txt>
                <Txt size="sm" muted>{r5('r5.st.myStatusSub')}</Txt>
              </View>
              {check(toStatus)}
            </Pressable>
          ) : (
            <Pressable onPress={() => toggle(item.t)} accessibilityRole="checkbox" accessibilityState={{ checked: isOn(item.t) }} accessibilityLabel={item.t.name}
              style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 10 }, pressed && { opacity: 0.6 }]}>
              <Avatar name={item.t.name} id={item.t.id} size={48} />
              <Txt weight="600" size="lg" numberOfLines={1} style={{ flex: 1 }}>{item.t.name}</Txt>
              {item.t.kind === 'group' && <Ionicons name="people" size={16} color={t.colors.textFaint} />}
              {check(isOn(item.t))}
            </Pressable>
          )}
          ListEmptyComponent={<View style={{ paddingTop: 40, alignItems: 'center' }}><Txt faint>{tr('chat.noForwardContacts')}</Txt></View>}
          contentContainerStyle={{ paddingBottom: 100 }}
        />
      )}
      {!!share && chosen.length > 0 && (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, backgroundColor: t.colors.card, borderTopWidth: 1, borderTopColor: t.colors.border }}>
          <Txt numberOfLines={1} style={{ flex: 1 }} weight="600">{chosen.join(', ')}</Txt>
          <Pressable onPress={() => { void send(share) }} disabled={busy} accessibilityRole="button" accessibilityLabel={rm('rmisc.share.toChat')}
            style={({ pressed }) => [{ width: 54, height: 54, borderRadius: 27, backgroundColor: '#22C55E', alignItems: 'center', justifyContent: 'center' }, (pressed || busy) && { opacity: 0.7 }]}>
            {busy ? <ActivityIndicator color="#fff" /> : <Ionicons name="send" size={24} color="#fff" />}
          </Pressable>
        </View>
      )}
    </Screen>
  )
}
