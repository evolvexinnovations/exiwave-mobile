import { useMemo, useState } from 'react'
import { View, FlatList, Pressable, TextInput, Modal, ActivityIndicator, Alert, Share } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Header, Button } from '../ui/components'
import { useTheme } from '../ui/theme'
import { PeerAvatar, GroupAvatar } from '../ui/PhotoAvatar'
import { PhoneInput } from '../ui/PhoneInput'
import { useMe } from '../hooks/useMe'
import { useAuthStore } from '../core/auth/authStore'
import { useCallStore } from '../core/calls/callStore'
import { usePeople } from '../features/contacts/discovery'
import { matchesQuery } from '../shared/contactSearch'
import { presenceApi } from '../modules/presence'
import { contactsApi } from '../modules/contacts'
import { groupsApi } from '../modules/groups'
import { presenceLine } from '../features/groups/groupPresenceModel'
import { usePxT } from '../core/i18n/extra/privacyx'
import { currentLocale } from '../core/i18n'
import { APP_CONFIG } from '../core/config'
import { useNcT } from '../core/i18n/extra/newCall1230'
import { useRListT } from '../core/i18n/extra/r1116List'
import { VerifiedMark, BADGE_SIZE } from '../features/verified/VerifiedBadge'
import { errorMessage } from '../shared/errors'

type Media = 'AUDIO' | 'VIDEO'

/**
 * 30 Dec (owner mockup "ExiWave New Call Contacts Screen"): Calls → New call. Search, three options (call a new
 * number, video call a new number, group call), then "Your Contacts on ExiWave (N)" with each person's online /
 * last seen and a video and a voice button.
 */
export default function NewCall() {
  const t = useTheme()
  const n = useNcT()
  const router = useRouter()
  const me = useMe()
  const myId = useAuthStore((s) => s.userId)
  const people = usePeople()
  const startCall = useCallStore((s) => s.startOutgoing)
  const startGroupCall = useCallStore((s) => s.startGroupCall)
  const [query, setQuery] = useState('')
  const [numberFor, setNumberFor] = useState<Media | null>(null)
  const [groups, setGroups] = useState(false)

  const contacts = useMemo(() => people.on.filter((p) => p.userId !== myId && matchesQuery(query, p.name, p.phone)), [people.on, query, myId])
  const call = (userId: string, media: Media) => { void startCall(userId, media) }
  const option = (icon: keyof typeof Ionicons.glyphMap, title: string, sub: string, onPress: () => void) => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={title}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10, paddingHorizontal: t.spacing.lg }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: t.colors.primary, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={22} color="#fff" />
      </View>
      <View style={{ flex: 1 }}>
        <Txt weight="700" color={t.colors.primary}>{title}</Txt>
        <Txt size="xs" muted numberOfLines={1}>{sub}</Txt>
      </View>
      <Ionicons name="chevron-forward" size={20} color={t.colors.textMuted} />
    </Pressable>
  )
  const roundBtn = (icon: keyof typeof Ionicons.glyphMap, label: string, onPress: () => void) => (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={4}
      style={({ pressed }) => [{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: t.colors.glassBorder, backgroundColor: t.colors.glassCard }, pressed && { opacity: 0.7 }]}>
      <Ionicons name={icon} size={18} color={t.colors.text} />
    </Pressable>
  )

  const header = (
    <View collapsable={false}>
      <View style={{ paddingHorizontal: t.spacing.lg, paddingBottom: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, height: 46, borderRadius: 23, paddingHorizontal: 16, backgroundColor: t.colors.glassCard, borderWidth: 1, borderColor: t.colors.glassBorder }}>
          <Ionicons name="search" size={18} color={t.colors.textMuted} />
          <TextInput value={query} onChangeText={setQuery} placeholder={n('nc.search')} placeholderTextColor={t.colors.textFaint}
            style={{ flex: 1, color: t.colors.text, fontSize: 15, paddingVertical: 0 }} accessibilityLabel={n('nc.search')} />
          {!!query && <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityRole="button"><Ionicons name="close-circle" size={18} color={t.colors.textMuted} /></Pressable>}
        </View>
      </View>
      {!query && (
        <View>
          {option('call-outline', n('nc.newCall'), n('nc.newCallSub'), () => setNumberFor('AUDIO'))}
          {option('videocam-outline', n('nc.newVideo'), n('nc.newVideoSub'), () => setNumberFor('VIDEO'))}
          {option('people-outline', n('nc.group'), n('nc.groupSub'), () => setGroups(true))}
        </View>
      )}
      <Txt weight="800" style={{ paddingHorizontal: t.spacing.lg, paddingTop: 14, paddingBottom: 6 }}>{n('nc.contacts', { n: contacts.length })}</Txt>
    </View>
  )

  return (
    <Screen>
      <Header title={n('nc.title')} onBack={() => router.back()}
        right={<View style={{ flexDirection: 'row', gap: 8 }}>{roundBtn('videocam-outline', n('nc.newVideo'), () => setNumberFor('VIDEO'))}{roundBtn('call-outline', n('nc.newCall'), () => setNumberFor('AUDIO'))}</View>} />
      <FlatList
        data={contacts}
        keyExtractor={(p) => p.userId}
        ListHeaderComponent={header}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 40 }}
        ListEmptyComponent={people.state === 'loading' ? <ActivityIndicator style={{ marginTop: 24 }} color={t.colors.primary} /> : query ? <Txt muted style={{ textAlign: 'center', marginTop: 24 }}>{n('nc.none')}</Txt> : null}
        renderItem={({ item }) => (
          <ContactRow userId={item.userId} name={item.name} onOpen={() => router.push({ pathname: '/contact/[id]', params: { id: item.userId } })}
            right={<View style={{ flexDirection: 'row', gap: 8 }}>{roundBtn('videocam-outline', n('nc.newVideo'), () => call(item.userId, 'VIDEO'))}{roundBtn('call-outline', n('nc.newCall'), () => call(item.userId, 'AUDIO'))}</View>} />
        )}
        ListFooterComponent={!query && myId ? (
          // Me, last (as in the mockup): opens "Message yourself" - you can't call yourself.
          <ContactRow userId={myId} name={n('nc.you', { name: me.data?.displayName ?? '' })} subtitle={n('nc.messageYourself')}
            onOpen={() => router.replace({ pathname: '/chat/[id]', params: { id: myId, kind: 'direct' } })} />
        ) : null}
      />
      <NumberCall media={numberFor} onClose={() => setNumberFor(null)} onCall={(id, media) => { setNumberFor(null); call(id, media) }} />
      <GroupPicker visible={groups} onClose={() => setGroups(false)} onPick={(id) => { setGroups(false); void startGroupCall(id, 'AUDIO') }} />
    </Screen>
  )
}

function ContactRow({ userId, name, subtitle, right, onOpen }: { userId: string; name: string; subtitle?: string; right?: React.ReactNode; onOpen: () => void }) {
  const t = useTheme()
  const n = useNcT()
  const px = usePxT()
  const presence = useQuery({ queryKey: ['presence', userId], queryFn: () => presenceApi.of(userId), enabled: !subtitle, staleTime: 30_000, retry: false })
  const online = !!presence.data?.online
  const line = subtitle ?? (presence.data ? (online ? n('nc.online') : presenceLine(false, presence.data.lastSeenAt, px, currentLocale())) : null)
  return (
    <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={name}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: t.spacing.lg, borderBottomWidth: 1, borderBottomColor: t.colors.border }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <PeerAvatar name={name} id={userId} size={46} />
      <View collapsable={false} style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Txt weight="700" numberOfLines={1} style={{ flexShrink: 1 }}>{name}</Txt>
          <VerifiedMark userId={userId} size={BADGE_SIZE.list} />
        </View>
        {!!line && (
          <View collapsable={false} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            {online && !subtitle && <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: '#22C55E' }} />}
            <Txt size="xs" muted numberOfLines={1}>{line}</Txt>
          </View>
        )}
      </View>
      {right}
    </Pressable>
  )
}

/** "Start a New Call" / "Start a New Video Call": a number → the ExiWave account with it → the call. */
function NumberCall({ media, onClose, onCall }: { media: Media | null; onClose: () => void; onCall: (userId: string, media: Media) => void }) {
  const t = useTheme()
  const n = useNcT()
  const [national, setNational] = useState('')
  const [e164, setE164] = useState('')
  const [ok, setOk] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notOn, setNotOn] = useState(false)
  const rl = useRListT()
  const close = () => { setNational(''); setE164(''); setOk(false); setNotOn(false); onClose() }
  async function go() {
    if (!media || !ok || busy) return
    setBusy(true); setNotOn(false)
    try {
      const found = (await contactsApi.discover([e164]))[0]
      if (found?.userId) { setNational(''); setE164(''); setOk(false); onCall(found.userId, media) } else setNotOn(true)
    } catch (e) { Alert.alert(n('nc.title'), errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <Modal visible={media !== null} transparent animationType="fade" onRequestClose={close}>
      <Pressable onPress={close} style={{ flex: 1, backgroundColor: 'rgba(10,8,30,0.5)', justifyContent: 'center', padding: 24 }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: t.colors.card, borderRadius: 22, padding: 20, gap: 14 }}>
          <Txt size="lg" weight="800">{media === 'VIDEO' ? n('nc.newVideo') : n('nc.newCall')}</Txt>
          <PhoneInput label={n('nc.number')} value={national} onChange={(nat, e, valid) => { setNational(nat); setE164(e); setOk(valid); setNotOn(false) }} autoFocus onSubmitEditing={() => void go()} />
          {notOn && (
            <View style={{ gap: 8 }}>
              <Txt size="sm" muted>{n('nc.notOn')}</Txt>
              <Button title={n('nc.invite')} variant="secondary" onPress={() => { void Share.share({ message: rl('rlist.nc.inviteText').replace('{name}', '').replace('{url}', APP_CONFIG.inviteUrl) }).catch(() => {}) }} />
            </View>
          )}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Button title={n('nc.cancel')} variant="secondary" onPress={close} /></View>
            <View style={{ flex: 1 }}><Button title={busy ? '…' : media === 'VIDEO' ? n('nc.videoNumber') : n('nc.callNumber')} onPress={() => void go()} disabled={!ok || busy} /></View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

/** "Create a Group Call": pick one of my groups; everyone in it is called. */
function GroupPicker({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (groupId: string) => void }) {
  const t = useTheme()
  const n = useNcT()
  const q = useQuery({ queryKey: ['groups', 'mine', 'call-picker'], queryFn: () => groupsApi.mine(0, 100), enabled: visible })
  const list = q.data?.items ?? []
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(10,8,30,0.5)', justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ maxHeight: '70%', backgroundColor: t.colors.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 16, paddingBottom: 28 }}>
          <Txt size="lg" weight="800" style={{ paddingHorizontal: 20, paddingBottom: 8 }}>{n('nc.pickGroup')}</Txt>
          {q.isLoading ? <ActivityIndicator style={{ margin: 20 }} color={t.colors.primary} />
            : list.length === 0 ? <Txt muted style={{ padding: 20 }}>{n('nc.noGroups')}</Txt>
            : (
              <FlatList data={list} keyExtractor={(g) => g.id} renderItem={({ item }) => (
                <Pressable onPress={() => onPick(item.id)} accessibilityRole="button" accessibilityLabel={item.name}
                  style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 20 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                  <GroupAvatar groupId={item.id} size={44} avatarUpdatedAt={item.avatarUpdatedAt} />
                  <View style={{ flex: 1 }}>
                    <Txt weight="700" numberOfLines={1}>{item.name}</Txt>
                    <Txt size="xs" muted>{n('nc.members', { n: item.memberCount })}</Txt>
                  </View>
                  <Ionicons name="call-outline" size={20} color={t.colors.primary} />
                </Pressable>
              )} />
            )}
        </Pressable>
      </Pressable>
    </Modal>
  )
}
