import { useEffect, useState } from 'react'
import { TextInput } from 'react-native'
import { matchesCallSearch } from '../../features/calls/callSearch'
import { useNcT } from '../../core/i18n/extra/newCall1230'
import { SwipeRow } from '../../ui/SwipeRow'
import { View, FlatList, Pressable, RefreshControl, Alert, ToastAndroid, Platform, BackHandler, ScrollView } from 'react-native'
import { useFxhT, type FxhKey } from '../../core/i18n/extra/fixesHome'
import { errorMessage } from '../../shared/errors'
import { useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import { Screen, Txt, Row, Empty, Loader, GlassIconButton } from '../../ui/components'
import { PeerAvatar } from '../../ui/PhotoAvatar'
import { useTheme, BRAND } from '../../ui/theme'
import { callsApi } from '../../modules/calls'
import { useAuthStore } from '../../core/auth/authStore'
import { useCallerIdentity } from '../../features/calls/callerIdentity'
import { useCallStore } from '../../core/calls/callStore'
import { shortTime, shortDate } from '../../shared/time'
import type { CallView } from '../../modules/types'
import { useT, type StringKey } from '../../core/i18n'
import { useUiT } from '../../core/i18n/extra/ui'
import { useW8T } from '../../core/i18n/extra/wave8'
import { isMissedCall, groupMissed } from '../../features/calls/callHistory'
import { groupRowsFor, mergeNewestFirst, rowKey, callIdsFor, toggleKey } from '../../features/calls/groupCallHistory'
import { useR5T } from '../../core/i18n/extra/r1205'
import { useParT } from '../../core/i18n/extra/parity'
import { callLinksApi } from '../../modules/round5'
import { LinkRow, sortLinks } from '../call-links'
import { notOverYet } from '../../features/calls/callLinks'
import { useR8T } from '../../core/i18n/extra/round8more'
import { useR8Prefs } from '../../features/security/r8Prefs'
import { callDurationSec, formatDuration } from '../../features/calls/r1116CallModel'
import { useRCallT } from '../../core/i18n/extra/r1116Call'
import { useLkT } from '../../core/i18n/extra/look1221'
import { sectioned, favoritePeople, type CallFilter, type Section } from '../../features/calls/callsLookModel'
import { useContacts } from '../../hooks/useMe'
import { useChatPrefs } from '../../features/chat/chatPrefs'

type Filter = CallFilter

/** 30 Dec (owner: "hide + icons in calls"): the round New call button stays in the code, switched off. */
const SHOW_NEW_CALL_BUTTON = false

export default function CallsScreen() {
  const t = useTheme()
  const tr = useT()
  const u = useUiT()
  const w = useW8T()
  const router = useRouter()
  const myId = useAuthStore((s) => s.userId)
  const startCall = useCallStore((s) => s.startOutgoing)
  const [filter, setFilter] = useState<Filter>('all')
  const fx = useFxhT()
  const par = useParT()
  const r8 = useR8T()
  const rc = useRCallT()
  const durUnits = { h: rc('rcall.dur.h'), m: rc('rcall.dur.m'), s: rc('rcall.dur.s') }
  const silencedIds = useR8Prefs((s) => s.silencedCalls)
  const links = useQuery({ queryKey: ['call-links'], queryFn: callLinksApi.mine })
  const upcoming = sortLinks(links.data ?? []).filter((l) => notOverYet(l.scheduledAt)).slice(0, 3)
  const [refreshing, setRefreshing] = useState(false)
  async function refresh() { setRefreshing(true); await Promise.all([q.refetch(), groupQ.refetch()]).catch(() => {}); setRefreshing(false) }
  const q = useQuery({ queryKey: ['calls'], queryFn: async () => (await callsApi.history(0, 100)).items })

  const isMissed = isMissedCall
  const lk = useLkT()
  // 21 Dec (owner's reference): All / Missed / Incoming / Outgoing / Unknown; day sections; an Unknown section.
  const { contacts, nameOf } = useContacts()
  // 30 Dec (owner: "implement search option in calls"): search by name (saved name, ExiWave name, group name) or number.
  const nc = useNcT()
  const [search, setSearch] = useState('')
  const searching = search.trim().length > 0
  const contactIds = new Set(contacts.map((c) => c.userId))
  const peerOf = (c: CallView) => (c.callerId === myId ? c.calleeId : c.callerId)
  const isUnknown = (c: CallView) => contacts.length > 0 && !contactIds.has(peerOf(c))
  const filtered = (q.data ?? []).filter((c) => filter === 'all' || (filter === 'missed' ? isMissed(c) : filter === 'incoming' ? !c.outgoing : filter === 'outgoing' ? c.outgoing : isUnknown(c)))
  const favIds = useChatPrefs((st) => st.favorites).filter((k) => k.startsWith('direct:')).map((k) => k.slice(7))
  const favorites = favoritePeople(favIds, (q.data ?? []).map(peerOf))
  // Missed tab: back-to-back missed calls from the same person collapse into one row with a count.
  const directRows = (filter === 'missed' ? groupMissed(filtered, myId) : filtered.map((call) => ({ call, count: 1, ids: [call.id] })))
    .map((r) => ({ ...r, kind: 'direct' as const, at: r.call.createdAt }))
  // 5 Dec (owner): group calls are listed too, newest first with the 1:1 calls.
  const groupQ = useQuery({ queryKey: ['group-calls'], queryFn: () => callsApi.groupHistory(100), retry: false })
  const groupFilter = filter === 'missed' ? 'missed' : filter === 'outgoing' ? 'outgoing' : filter === 'all' ? 'all' : null
  const allRows = mergeNewestFirst(directRows, groupFilter ? groupRowsFor(groupQ.data, groupFilter, myId) : [])
  const qcache = useQueryClient()
  const peerName = (id: string) => {
    const p = qcache.getQueryData<{ displayName?: string | null; phoneNumber?: string | null }>(['profile', id])
    const n = nameOf(id)
    return { name: n !== 'Unknown' ? n : p?.displayName ?? '', phone: p?.phoneNumber ?? null, also: p?.displayName ?? '' }
  }
  const rows = searching ? allRows.filter((r) => {
    if (r.kind !== 'direct') return matchesCallSearch(search, r.groupName)
    const who = peerName(peerOf(r.call))
    return matchesCallSearch(search, who.name, who.phone) || matchesCallSearch(search, who.also)
  }) : allRows
  type AnyRow = (typeof rows)[number]
  const listItems: Section<AnyRow>[] = sectioned(rows, (r) => r.at, filter === 'all' ? (r) => r.kind === 'direct' && isUnknown(r.call) : undefined)
  const sectionTitle = (b: string, unknown?: boolean) => unknown ? lk('lk.calls.unknown') : b === 'today' ? lk('lk.today') : b === 'yesterday' ? lk('lk.yesterday') : shortDate(`${b}T12:00:00`)
  const startGroupCall = useCallStore((s) => s.startGroupCall)
  const joinGroupCall = useCallStore((s) => s.joinGroupCall)
  const r5 = useR5T()
  // 5 Dec (owner): select calls (long-press, then tap more) and delete them from MY call log; or clear it all.
  const qc = useQueryClient()
  const [sel, setSel] = useState<string[]>([])
  const selecting = sel.length > 0
  useEffect(() => {
    if (!selecting) return
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setSel([]); return true })
    return () => sub.remove()
  }, [selecting])
  const done = () => { if (Platform.OS === 'android') ToastAndroid.show(r5('r5.cl.done'), ToastAndroid.SHORT) }
  const refreshLogs = () => Promise.all([qc.invalidateQueries({ queryKey: ['calls'] }), qc.invalidateQueries({ queryKey: ['group-calls'] })])
  function deleteSelected() { deleteIds(callIdsFor(rows, sel)) }
  function deleteIds(ids: string[]) {
    if (!ids.length) { setSel([]); return }
    Alert.alert(ids.length === 1 ? r5('r5.cl.ask1') : r5('r5.cl.askN', { n: ids.length }), r5('r5.cl.hint'), [
      { text: r5('r5.cl.cancel'), style: 'cancel' },
      { text: r5('r5.cl.delete'), style: 'destructive', onPress: () => {
        callsApi.deleteFromLog(ids).then(() => { setSel([]); done(); return refreshLogs() }).catch(() => Alert.alert(r5('r5.cl.failed')))
      } },
    ])
  }
  function clearAll() {
    Alert.alert(r5('r5.cl.clearAsk'), r5('r5.cl.hint'), [
      { text: r5('r5.cl.cancel'), style: 'cancel' },
      { text: r5('r5.cl.clear'), style: 'destructive', onPress: () => {
        callsApi.clearLog().then(() => { setSel([]); done(); return refreshLogs() }).catch(() => Alert.alert(r5('r5.cl.failed')))
      } },
    ])
  }
  const filters: { key: Filter; label: string; icon?: keyof typeof Ionicons.glyphMap }[] = [
    { key: 'all', label: tr('calls.filter.all') }, { key: 'missed', label: tr('calls.filter.missed') }, { key: 'incoming', label: lk('lk.calls.incoming') },
    { key: 'outgoing', label: lk('lk.calls.outgoing') }, { key: 'unknown', label: lk('lk.calls.unknown'), icon: 'shield-checkmark-outline' }
  ]

  const header = (
    <View collapsable={false}>
      {/* Filters in one glowing pill bar (reference) */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginHorizontal: t.spacing.lg, marginBottom: t.spacing.md, borderRadius: 22, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.glassCard }}
        contentContainerStyle={{ padding: 4, gap: 2 }}>
        {filters.map((f) => {
          const active = filter === f.key
          return (
            <Pressable key={f.key} onPress={() => { setFilter(f.key); setSel([]) }} accessibilityRole="tab" accessibilityState={{ selected: active }} style={{ height: 40, borderRadius: 16, overflow: 'hidden' }}>
              {active
                ? <LinearGradient colors={t.colors.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 5 }}>{f.icon && <Ionicons name={f.icon} size={15} color="#fff" />}<Txt weight="800" color="#fff">{f.label}</Txt></LinearGradient>
                : <View style={{ flex: 1, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 5 }}>{f.icon && <Ionicons name={f.icon} size={15} color={t.colors.textMuted} />}<Txt weight="600" muted>{f.label}</Txt></View>}
            </Pressable>
          )
        })}
      </ScrollView>
      {/* 21 Dec (tester row 5, owner agreed): no Create call link card on Calls. Call links stay in the Home ⋮ menu;
          links already scheduled still show under Upcoming. */}
      {favorites.length > 0 && !selecting && !searching && (
        <View style={{ paddingHorizontal: t.spacing.lg, paddingTop: 14 }}>
          <Row><Txt weight="700" muted style={{ flex: 1 }}>{lk('lk.calls.favorites')}</Txt></Row>
          <Row style={{ paddingTop: 10 }} gap={16}>
            {favorites.map((id) => (
              <Pressable key={id} onPress={() => router.push({ pathname: '/contact/[id]', params: { id } } as never)} accessibilityRole="button" style={{ alignItems: 'center', width: 58, gap: 4 }}>
                <PeerName id={id}>{(name) => <PeerAvatar name={name} id={id} size={56} />}</PeerName>
                <PeerName id={id}>{(name) => <Txt size="sm" numberOfLines={1}>{name.split(' ')[0]}</Txt>}</PeerName>
              </Pressable>
            ))}
          </Row>
        </View>
      )}
      {upcoming.length > 0 && !searching && (
        <View style={{ paddingHorizontal: t.spacing.lg, paddingBottom: 4 }}>
          <Txt size="sm" weight="700" muted style={{ paddingTop: 6 }}>{par('par.cl.upcoming')}</Txt>
          {upcoming.map((l) => <LinkRow key={l.id} l={l} onPress={() => router.push({ pathname: '/call/[token]', params: { token: l.token } } as never)} />)}
        </View>
      )}
      {/* 15 Dec (owner): the "Make secure audio calls" banner is gone. */}
    </View>
  )

  return (
    <Screen glow>
      {selecting ? (
        <Row style={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.sm, paddingBottom: t.spacing.md, gap: 10 }}>
          <GlassIconButton name="close" iconSize={22} onPress={() => setSel([])} />
          <Txt size="xl" weight="800" numberOfLines={1} style={{ flex: 1 }}>{r5('r5.cl.selected', { n: sel.length })}</Txt>
          {/* 17 Dec (tester TC48): a clear "Select all" button (a checkbox pill) beside the count and Delete; tapped
              again with everything picked, it clears the selection. */}
          {(() => {
            const all = rows.filter((r) => !(r.kind === 'group' && r.active)).map(rowKey)
            const allOn = all.length > 0 && all.every((k) => sel.includes(k))
            return (
              <Pressable onPress={() => setSel(allOn ? [] : all)} hitSlop={6} accessibilityRole="checkbox" accessibilityState={{ checked: allOn }} accessibilityLabel={r5('r5.cl.selectAll')}
                style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, paddingHorizontal: 12, borderRadius: 19, borderWidth: 1.5, borderColor: t.colors.primary, backgroundColor: allOn ? t.colors.primary : 'transparent' }, pressed && { opacity: 0.75 }]}>
                <Ionicons name={allOn ? 'checkbox' : 'square-outline'} size={18} color={allOn ? '#fff' : t.colors.primary} />
                <Txt weight="800" size="sm" color={allOn ? '#fff' : t.colors.primary}>{r5('r5.cl.selectAll')}</Txt>
              </Pressable>
            )
          })()}
          <GlassIconButton name="trash-outline" iconSize={22} onPress={deleteSelected} />
        </Row>
      ) : (
      <Row style={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.sm, paddingBottom: t.spacing.md, gap: 10 }}>
        <LinearGradient colors={t.colors.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 36, height: 36, borderRadius: 13, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="call" size={19} color="#fff" /></LinearGradient>
        <Txt size="xxl" weight="800" style={{ flex: 1, letterSpacing: -0.5 }}>{tr('calls.title')}</Txt>
        {/* 30 Dec (owner): "hide + icons in calls" - no + here and no New call button at the bottom. */}
        <GlassIconButton name="ellipsis-vertical" iconSize={20} onPress={() => Alert.alert(r5('r5.cl.more'), undefined, [
          { text: r5('r5.cl.cancel'), style: 'cancel' },
          { text: r5('r5.cl.clear'), style: 'destructive', onPress: clearAll },
        ])} />
      </Row>
      )}
      {!selecting && (
        <View style={{ marginHorizontal: t.spacing.lg, marginBottom: t.spacing.md, height: 46, borderRadius: 23, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.glassCard, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 }}>
          <Ionicons name="search" size={18} color={t.colors.textMuted} />
          <TextInput value={search} onChangeText={setSearch} placeholder={nc('nc.searchCalls')} placeholderTextColor={t.colors.textMuted} autoCapitalize="none" returnKeyType="search"
            accessibilityLabel={nc('nc.searchCalls')} style={{ flex: 1, color: t.colors.text, fontSize: 15, paddingVertical: 0 }} />
          {searching && <Pressable onPress={() => setSearch('')} hitSlop={10} accessibilityRole="button"><Ionicons name="close-circle" size={18} color={t.colors.textMuted} /></Pressable>}
        </View>
      )}
      {q.isLoading ? <Loader /> : q.isError && !q.data ? (
        <Empty icon="cloud-offline-outline" title={fx('fxh.callsFailed')} message={errorMessage(q.error, fx('fxh.loadFailedHint'))} actionTitle={fx('fxh.retry')} onAction={() => void q.refetch()} />
      ) : (
        <FlatList
          data={listItems}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.colors.primary} />}
          keyExtractor={(it) => (it.kind === 'section' ? it.key : rowKey(it.row))}
          extraData={sel}
          contentContainerStyle={{ paddingBottom: 96 }}
          ListHeaderComponent={header}
          renderItem={({ item: it }) => {
            if (it.kind === 'section') {
              return (
                <Row style={{ paddingHorizontal: t.spacing.lg, paddingTop: 14, paddingBottom: 4 }} gap={6}>
                  {it.unknown && <Ionicons name="shield-outline" size={18} color={t.colors.text} />}
                  <Txt weight="700" muted={!it.unknown} style={{ flex: 1 }}>{sectionTitle(it.bucket, it.unknown)}</Txt>
                  {it.count ? <View style={{ minWidth: 30, height: 24, borderRadius: 12, paddingHorizontal: 8, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}><Txt size="sm" weight="800" color={BRAND.purple}>{it.count}</Txt></View> : null}
                </Row>
              )
            }
            const row = it.row
            if (row.kind === 'group') {
              const g = row
              const video = g.media === 'VIDEO'
              const title = g.active ? r5('r5.gcall.ongoing') : r5(g.missed ? (video ? 'r5.gcall.missedVideo' : 'r5.gcall.missedVoice') : (video ? 'r5.gcall.video' : 'r5.gcall.voice'))
              const dur = !g.missed && g.durationMs > 0 ? ` · ${formatDuration(Math.round(g.durationMs / 1000), durUnits)}` : ''
              const tone = g.missed ? t.colors.danger : g.active ? t.colors.success : t.colors.textMuted
              return (
                <SwipeRow disabled={selecting || g.active} onRight={() => startGroupCall(g.groupId, g.media)} rightIcon={video ? 'videocam' : 'call'}
                  onLeft={() => deleteIds([g.id])} leftIcon="trash">
                <Pressable onPress={() => (selecting ? (!g.active && setSel((k) => toggleKey(k, rowKey(g)))) : router.push({ pathname: '/chat/[id]', params: { id: g.groupId, kind: 'group' } } as never))}
                  onLongPress={() => { if (!g.active) setSel((k) => toggleKey(k, rowKey(g))) }} delayLongPress={350} accessibilityRole="button"
                  accessibilityState={selecting ? { selected: sel.includes(rowKey(g)) } : undefined}
                  accessibilityLabel={`${g.groupName}. ${title}`} style={({ pressed }) => [sel.includes(rowKey(g)) && { backgroundColor: t.colors.accentSoft }, pressed && { opacity: 0.6 }]}>
                  <Row style={{ paddingHorizontal: t.spacing.lg, paddingVertical: 10 }} gap={14}>
                    <View style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
                      <Ionicons name="people" size={26} color={BRAND.purple} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Txt weight="800" size="lg" numberOfLines={1} style={{ fontSize: 16 }}>{g.groupName}</Txt>
                      <Row gap={4}>
                        <Ionicons name={g.outgoing ? 'arrow-up-outline' : 'arrow-down-outline'} size={13} color={tone} />
                        <Ionicons name={video ? 'videocam' : 'call'} size={12} color={tone} />
                        <Txt size="sm" color={tone} numberOfLines={1} style={{ flexShrink: 1 }}>{title} · {shortTime(g.at)}{dur}</Txt>
                      </Row>
                    </View>
                    <Pressable onPress={() => (selecting ? (!g.active && setSel((k) => toggleKey(k, rowKey(g)))) : g.active ? joinGroupCall(g.id, g.groupId, g.media) : startGroupCall(g.groupId, g.media))} hitSlop={6} accessibilityRole="button"
                      accessibilityLabel={g.active ? r5('r5.gcall.ongoing') : r5('r5.gcall.callAgain')}
                      style={({ pressed }) => [{ width: 46, height: 46, borderRadius: 23, backgroundColor: t.colors.accentSoft, borderWidth: 1, borderColor: `rgba(${BRAND.accentRgb},0.35)`, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.6 }]}>
                      <Ionicons name={video ? 'videocam' : 'call'} size={20} color={BRAND.purple} />
                    </Pressable>
                  </Row>
                </Pressable>
                </SwipeRow>
              )
            }
            const { call: item, count, ids } = row
            const key = rowKey(row)
            const picked = sel.includes(key)
            const peer = item.callerId === myId ? item.calleeId : item.callerId
            const missed = isMissed(item)
            // Silence unknown callers: the call never rang here.
            const silenced = !item.outgoing && silencedIds.includes(item.id)
            const secs = callDurationSec(item)
            return (
              // 6 Dec: swipe right → call back, left → delete from the call log.
              <SwipeRow disabled={selecting} onRight={() => startCall(peer, item.media)} rightIcon={item.media === 'VIDEO' ? 'videocam' : 'call'}
                onLeft={() => deleteIds(ids)} leftIcon="trash">
              <Pressable onPress={() => (selecting ? setSel((k) => toggleKey(k, key)) : router.push({ pathname: '/call/details', params: { id: item.id, ...(ids.length > 1 ? { ids: ids.join(',') } : {}) } } as never))}
                onLongPress={() => setSel((k) => toggleKey(k, key))} delayLongPress={350} accessibilityRole="button" accessibilityLabel={rc('rcall.openDetails')}
                accessibilityState={selecting ? { selected: picked } : undefined}
                style={({ pressed }) => [picked && { backgroundColor: t.colors.accentSoft }, pressed && { opacity: 0.6 }]}>
              <Row style={{ paddingHorizontal: t.spacing.lg, paddingVertical: 10 }} gap={14}>
                <PeerName id={peer}>{(name) => <PeerAvatar name={name} id={peer} size={56} />}</PeerName>
                <View style={{ flex: 1 }}>
                  <PeerName id={peer}>{(name) => <Txt weight="800" size="lg" numberOfLines={1} style={{ fontSize: 16 }}>{name}</Txt>}</PeerName>
                  <Row gap={4}>
                    <Ionicons name={silenced ? 'notifications-off-outline' : item.outgoing ? 'arrow-up-outline' : 'arrow-down-outline'} size={14} color={missed && !silenced ? t.colors.danger : item.outgoing ? BRAND.purple : t.colors.success} style={{ transform: [{ rotate: '45deg' }] }} />
                    <Ionicons name={item.media === 'VIDEO' ? 'videocam' : 'call'} size={13} color={missed && !silenced ? t.colors.danger : item.outgoing ? BRAND.purple : t.colors.success} />
                    <Txt size="sm" color={missed && !silenced ? t.colors.danger : t.colors.textMuted} numberOfLines={1} style={{ flexShrink: 1 }}>
                      {silenced ? r8('r8.sil.label') : callLine(item, missed, lk(item.media === 'VIDEO' ? 'lk.calls.video' : 'lk.calls.voice'), lk('lk.calls.missed'), callLabel(item, tr, fx), tr)}{count > 1 ? ` (${count})` : ''}{secs !== null && count === 1 && !missed ? ` · ${formatDuration(secs, durUnits)}` : ''}
                    </Txt>
                    {missed && !silenced && <View style={{ paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, borderWidth: 1, borderColor: t.colors.danger, backgroundColor: 'rgba(255,77,109,0.15)' }}><Txt size="xs" weight="700" color={t.colors.danger}>{lk('lk.calls.missedTag')}</Txt></View>}
                  </Row>
                </View>
                <Txt size="sm" muted>{shortTime(item.createdAt)}</Txt>
                <Pressable onPress={() => (selecting ? setSel((k) => toggleKey(k, key)) : startCall(peer, item.media))} hitSlop={10} accessibilityRole="button" accessibilityLabel={missed ? w('w8.calls.callBack') : u('ui.quickCall')}
                  style={({ pressed }) => [{ width: 36, height: 40, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.6 }]}>
                  <Ionicons name={item.media === 'VIDEO' ? 'videocam-outline' : 'call-outline'} size={24} color={missed ? t.colors.danger : item.media === 'VIDEO' && !item.outgoing ? BRAND.purple : t.colors.text} />
                </Pressable>
              </Row>
              </Pressable>
              </SwipeRow>
            )
          }}
          ListEmptyComponent={searching ? <View style={{ paddingTop: 20 }}><Empty icon="search-outline" title={nc('nc.noCalls')} /></View> : filter === 'missed'
            ? <View style={{ paddingTop: 20 }}><Empty icon="call-outline" title={w('w8.calls.missedEmpty')} message={w('w8.calls.missedHint')} /></View>
            : filter === 'outgoing'
              ? <View style={{ paddingTop: 20 }}><Empty icon="arrow-up-outline" title={tr('calls.empty.title')} message={tr('calls.empty.hint')} /></View>
              : <View style={{ paddingTop: 20 }}><Empty icon="call" title={tr('calls.empty.title')} message={tr('calls.empty.hint')} actionTitle={tr('newChat.title')} onAction={() => router.push('/new-call' as never)} /></View>}
        />
      )}
      {SHOW_NEW_CALL_BUTTON && !selecting && (
        <Pressable onPress={() => router.push('/new-call' as never)} accessibilityRole="button" accessibilityLabel={lk('lk.calls.new')}
          style={({ pressed }) => [{ position: 'absolute', right: t.spacing.lg, bottom: 16, borderRadius: 28, shadowColor: BRAND.violet, shadowOpacity: 0.7, shadowRadius: 16, elevation: 10 }, pressed && { opacity: 0.85 }]}>
          <LinearGradient colors={t.colors.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, height: 56, paddingHorizontal: 24, borderRadius: 28, borderWidth: 1, borderColor: 'rgba(216,180,254,0.45)' }}>
            <Ionicons name="call" size={22} color="#fff" />
            <Txt weight="800" size="lg" color="#fff">{lk('lk.calls.new')}</Txt>
          </LinearGradient>
        </Pressable>
      )}
    </Screen>
  )
}

/** Reference wording: "Voice call", "Missed · Voice call", "Declined · Video call" (direction is shown by the arrow). */
function callLine(c: CallView, missed: boolean, media: string, missedWord: string, outcome: string, tr: (k: StringKey) => string): string {
  if (missed) return `${missedWord} · ${media}`
  if (outcome === tr('calls.outgoing') || outcome === tr('calls.incoming')) return media
  return `${outcome} · ${media}`
}

/** A readable line for every outcome — never the server's raw code (FAILED, MAX_DURATION, RINGING…). */
function callLabel(c: CallView, tr: (k: StringKey) => string, fx: (k: FxhKey) => string): string {
  const dir = tr(c.outgoing ? 'calls.outgoing' : 'calls.incoming')
  switch (c.endReason) {
    case 'COMPLETED': case 'MAX_DURATION': return dir
    case 'DECLINED': return tr('calls.declined')
    case 'BUSY': return tr('calls.busy')
    case 'CANCELLED': case 'TIMEOUT': return tr(c.outgoing ? 'calls.cancelled' : 'calls.missed')
    case 'FAILED': return fx('fxh.callFailed')
  }
  if (c.state === 'ENDED') return dir
  return fx('fxh.callOngoing')
}

/** Same identity rules as the call screens: saved name → ExiWave name → number (never a bare "Unknown"). */
function PeerName({ id, children }: { id: string; children: (name: string) => React.ReactElement }) {
  return children(useCallerIdentity(id).title)
}
