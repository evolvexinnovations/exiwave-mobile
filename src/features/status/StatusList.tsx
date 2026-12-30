import { useSxT } from '../../core/i18n/extra/status1130'
import { useR5T } from '../../core/i18n/extra/r1205'
import { useLocale } from '../../core/i18n'
import { formatWhen } from '../chat/ScheduledUi'
import { isScheduled } from './statusSchedule'
import { useMemo, useState } from 'react'
import { useChatExtras } from '../chat/chatExtras'
import { View, ScrollView, Pressable, RefreshControl, ActivityIndicator } from 'react-native'
import { shortTime } from '../../shared/time'
import { useFxhT } from '../../core/i18n/extra/fixesHome'
import { useRouter } from 'expo-router'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { channelsApi } from '../../modules/round5'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row, Card, Empty, Button } from '../../ui/components'
import { useLkT } from '../../core/i18n/extra/look1221'
import { useW8T } from '../../core/i18n/extra/wave8'
import { useStatusPrivacy } from './statusPrivacy'
import { PhotoAvatar, PeerAvatar } from '../../ui/PhotoAvatar'
import { useMe } from '../../hooks/useMe'
import type { ComposeMode } from './ComposeStatus'
import { useTheme, BRAND } from '../../ui/theme'
import { statusApi } from '../../modules/status'
import { useContacts } from '../../hooks/useMe'
import { VerifiedMark, BADGE_SIZE } from '../verified/VerifiedBadge'
import { useAuthStore } from '../../core/auth/authStore'
import { useT } from '../../core/i18n'
import { useStatusT, StoryRing } from './ui'
import { useRStatusT } from '../../core/i18n/extra/r1116Status'
import { StatusMenuButton } from './StatusMenu'
import { useStatusTime } from './statusTime'
import { likeCount } from './r1116Model'
import { ChannelUpdates } from './ChannelUpdates'
import { ComposeStatus } from './ComposeStatus'
import { ChannelBadge } from '../../app/channels'
import { useT1229 } from '../../core/i18n/extra/tester1229'
import { ownedChannels, type StatusFilter } from './statusFilterModel'
import { fromFeed, fromMine, groupByAuthor, previewText, type AuthorStories } from './model'

/**
 * The status list (WhatsApp "Updates"): a "Status ⋮" bar (privacy + archive in the menu), My status, Recent
 * updates, Viewed updates, Muted updates. Rendered by the Status screen (its header has the ⋮, so
 * `menu="none"`) and by the home screen's Status tab — separate from the chat list.
 */
export function StatusList({ header, onCompose, menu = 'inline' }: { header?: React.ReactNode; onCompose: (mode?: ComposeMode) => void; menu?: 'inline' | 'none' }) {
  const t = useTheme()
  const tr = useT()
  const st = useStatusT()
  const sx = useSxT()
  const rs = useRStatusT()
  const when = useStatusTime()
  const [showMuted, setShowMuted] = useState(false)
  const router = useRouter()
  const { nameOf } = useContacts()
  const myId = useAuthStore((s) => s.userId) ?? 'me'
  const mine = useQuery({ queryKey: ['status', 'mine'], queryFn: statusApi.mine })
  const feed = useQuery({ queryKey: ['status', 'feed'], queryFn: () => statusApi.feed(100) })
  const fx = useFxhT()
  const me = useMe()

  const myStories = useMemo(() => fromMine(mine.data ?? [], myId), [mine.data, myId])
  const r5 = useR5T()
  const locale = useLocale()
  const [openedAt] = useState(() => Date.now())
  const nextScheduled = useMemo(() => (mine.data ?? []).map((m) => m.createdAt).filter((c) => isScheduled(c, openedAt)).sort()[0] ?? null, [mine.data, openedAt])
  const myViews = myStories.reduce((n, s) => n + (s.viewCount ?? 0), 0)
  const myLikes = useMemo(() => (mine.data ?? []).filter((s) => myStories.some((x) => x.id === s.id)).reduce((n, s) => n + likeCount(s), 0), [mine.data, myStories])
  const groups = useMemo(() => groupByAuthor(fromFeed(feed.data ?? [])), [feed.data])
  // 24 Dec (owner): once there's any status — from a followed channel or from my contacts — the screen is about
  // watching them, so Photo / Video / Text / Voice and "Add status" go away (My Status card's + still adds one).
  // Same query as ChannelUpdates, so it's one request.
  const channelFeed = useQuery({ queryKey: ['channels', 'statusFeed'], queryFn: channelsApi.statusFeed, staleTime: 60_000 })
  const anyStatus = groups.length > 0 || (channelFeed.data?.length ?? 0) > 0
  // 29 Dec (tester rows 50–51): my own channels with Add status each, and Recent updates with All / Contacts / Channels.
  const t9 = useT1229()
  const [filter, setFilter] = useState<StatusFilter>('all')
  const myChannelsQ = useQuery({ queryKey: ['channels', 'mine'], queryFn: channelsApi.mine, staleTime: 60_000 })
  const owned = useMemo(() => ownedChannels(myChannelsQ.data ?? []), [myChannelsQ.data])
  // 30 Dec (owner: "if a status was added we should not show 'No status yet'"): my own channels read their own live
  // statuses as well (the followed-channels feed could be a minute old, or miss a status posted from elsewhere).
  const qc = useQueryClient()
  const ownStatuses = useQueries({
    queries: owned.map((c) => ({ queryKey: ['channel-status-own', c.id], queryFn: () => channelsApi.statuses(c.id), staleTime: 30_000, refetchOnMount: 'always' as const }))
  })
  const latestOwn = (channelId: string): string | null => {
    const i = owned.findIndex((c) => c.id === channelId)
    return latestLiveStatus(channelFeed.data?.find((f) => f.channelId === channelId)?.latestAt ?? null, i >= 0 ? ownStatuses[i]?.data : undefined, openedAt)
  }
  const [channelCompose, setChannelCompose] = useState<{ id: string; name: string } | null>(null)
  const showChannels = filter !== 'contacts'
  const showContacts = filter !== 'channels'
  const mutedIds = useChatExtras((s) => s.mutedStatus)
  const recent = groups.filter((g) => g.unseen > 0 && !mutedIds.includes(g.authorId))
  const seen = groups.filter((g) => g.unseen === 0 && !mutedIds.includes(g.authorId))
  const muted = groups.filter((g) => mutedIds.includes(g.authorId))
  const labels = { photo: st('statusx.photoLabel'), video: st('statusx.videoLabel') }

  const openAuthor = (authorId: string) => router.push({ pathname: '/status/view', params: { author: authorId } })

  const renderGroup = (g: AuthorStories) => {
    const last = g.items[g.items.length - 1]
    return (
      <Card key={g.authorId} onPress={() => openAuthor(g.authorId)}>
        <Row>
          <StoryRing active={g.unseen > 0} segments={g.items.length}>
            <PeerAvatar name={nameOf(g.authorId)} id={g.authorId} size={46} />
          </StoryRing>
          <View style={{ flex: 1 }}>
            <Row gap={4}><Txt weight="700" numberOfLines={1} style={{ flexShrink: 1 }}>{nameOf(g.authorId)}</Txt><VerifiedMark userId={g.authorId} size={BADGE_SIZE.status} /></Row>
            <Txt size="xs" muted numberOfLines={1}>{when(last.createdAt)} · {last.reshare ? `↻ ${sx('sx.rs.badge')}` : (previewText(last.body, labels) || tr('status.seen'))}</Txt>
          </View>
          {g.unseen > 0 && <View style={{ minWidth: 20, height: 20, borderRadius: 10, backgroundColor: t.colors.primary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}><Txt size="xs" weight="700" color="#fff">{g.unseen}</Txt></View>}
        </Row>
      </Card>
    )
  }

  // 21 Dec (owner's reference Status screens): My Status card with "Who can see", round status rings in a row and a
  // big "Add status" button. 30 Dec (owner): the quick Photo / Video / Text / Voice buttons and Invite are gone.
  const lk = useLkT()
  const w8 = useW8T()
  const audience = useStatusPrivacy((x) => x.mode)
  const who = w8(audience === 'CONTACTS_EXCEPT' ? 'w8.privacy.except' : audience === 'SELECTED' ? 'w8.privacy.only' : 'w8.privacy.contacts')
  const [allRecent, setAllRecent] = useState(false)
  const [allSeen, setAllSeen] = useState(false)
  const ringRow = (list: AuthorStories[]) => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 14, paddingVertical: 4 }}>
      {list.map((g) => (
        <Pressable key={g.authorId} onPress={() => openAuthor(g.authorId)} accessibilityRole="button" accessibilityLabel={nameOf(g.authorId)} style={{ width: 64, alignItems: 'center', gap: 4 }}>
          <StoryRing active={g.unseen > 0} segments={g.items.length} size={60}><PeerAvatar name={nameOf(g.authorId)} id={g.authorId} size={52} /></StoryRing>
          <Txt weight="600" numberOfLines={1}>{nameOf(g.authorId).split(' ')[0]}</Txt>
          <Txt size="xs" muted numberOfLines={1}>{when(g.items[g.items.length - 1].createdAt)}</Txt>
        </Pressable>
      ))}
    </ScrollView>
  )
  const sectionHead = (title: string, onSeeAll?: () => void, open?: boolean) => (
    <Row style={{ marginTop: 4 }}>
      <Txt size="md" weight="800" style={{ flex: 1 }}>{title}</Txt>
      {onSeeAll && <Pressable onPress={onSeeAll} hitSlop={8} accessibilityRole="button"><Row gap={2}><Txt weight="700" color={BRAND.purple}>{lk('lk.seeAll')}</Txt><Ionicons name={open ? 'chevron-up' : 'chevron-forward'} size={16} color={BRAND.purple} /></Row></Pressable>}
    </Row>
  )

  return (
    <View style={{ flex: 1 }}>
    <ScrollView
      contentContainerStyle={{ paddingBottom: 150 }}
      refreshControl={<RefreshControl refreshing={feed.isFetching && !feed.isLoading} onRefresh={() => { void mine.refetch(); void feed.refetch() }} tintColor={t.colors.primary} />}
    >
      {header}
      <View style={{ paddingHorizontal: t.spacing.lg, gap: t.spacing.md }}>
        {menu === 'inline' && (
          // Always the first thing on the screen: the ⋮ never moves down however many people post.
          <Row style={{ marginBottom: -4 }}>
            <Txt size="xl" weight="800" style={{ flex: 1 }}>{rs('rstatus.title')}</Txt>
            <StatusMenuButton />
          </Row>
        )}
        {/* 28 Dec (tester row 19): with updates, My Status opens the list of them (each one, time, views). */}
        <Card onPress={() => (myStories.length > 0 ? router.push('/status/mine' as never) : onCompose('text'))}>
          <Row gap={14}>
            <View>
              <StoryRing active={myStories.length > 0} segments={myStories.length} own size={50}>
                <PhotoAvatar name={me.data?.displayName || st('statusx.you')} id={myId} size={42} avatarUpdatedAt={me.data?.avatarUpdatedAt} />
              </StoryRing>
              <Pressable onPress={() => onCompose()} hitSlop={12} accessibilityRole="button" accessibilityLabel={st('statusx.addToStatus')} style={{ position: 'absolute', right: -4, bottom: -4, width: 22, height: 22, borderRadius: 11, backgroundColor: BRAND.violet, borderWidth: 2, borderColor: t.colors.card, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="add" size={14} color="#fff" />
              </Pressable>
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Txt weight="800" size="md">{tr('status.my')}</Txt>
              <Txt size="sm" muted numberOfLines={1}>
                {myStories.length > 0
                  ? `${when(myStories[myStories.length - 1].createdAt)} · ${myStories.length} ${tr('status.active')}${myStories[myStories.length - 1].reshare ? ` · ↻ ${sx('sx.rs.badge')}` : ''}`
                  : st('statusx.myStatusHint')}
                {/* 6 Dec: my scheduled statuses (not up yet) — the next one's time. */}
                {nextScheduled ? ` · ⏰ ${r5('r5.ss.label', { when: formatWhen(nextScheduled, locale) })}` : ''}
              </Txt>
              <Row gap={8}>
                <Pressable onPress={() => router.push('/status/privacy' as never)} hitSlop={6} accessibilityRole="button"
                  style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 28, borderRadius: 14, borderWidth: 1, borderColor: t.colors.glassBorder, backgroundColor: t.colors.accentSoft }, pressed && { opacity: 0.7 }]}>
                  <Ionicons name="people" size={13} color={t.colors.textMuted} />
                  <Txt size="sm" muted numberOfLines={1}>{lk('lk.st.whoCanSee', { who })}</Txt>
                  <Ionicons name="chevron-forward" size={13} color={t.colors.textMuted} />
                </Pressable>
              </Row>
            </View>
            {myStories.length > 0 ? (
              // Who viewed my status — one tap, straight to the list.
              <Pressable onPress={() => router.push({ pathname: '/status/view', params: { author: 'me', viewers: '1' } })} hitSlop={8} accessibilityRole="button" accessibilityLabel={st('statusx.views')}
                style={{ alignSelf: 'flex-end', flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Ionicons name="eye-outline" size={16} color={t.colors.textMuted} />
                <Txt size="sm" muted>{myViews === 1 ? lk('lk.st.view1') : lk('lk.st.views', { n: myViews })}</Txt>
                {myLikes > 0 && <><Ionicons name="heart" size={14} color="#EF4444" style={{ marginLeft: 4 }} /><Txt size="sm" weight="700" color="#EF4444">{myLikes}</Txt></>}
              </Pressable>
            ) : (
              // 30 Dec (owner, WhatsApp): the camera opens Add status - Camera tile + Recents, with Text · Layout · Voice.
              <Pressable onPress={() => onCompose('image')} hitSlop={10} accessibilityRole="button" accessibilityLabel={lk('lk.st.photo')}
                style={({ pressed }) => [{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.6, backgroundColor: t.colors.surfaceAlt }]}>
                <Ionicons name="camera-outline" size={26} color={t.colors.textMuted} />
              </Pressable>
            )}
          </Row>
        </Card>

        {/* Owner's picture (29 Dec): "My Channels" — a card per channel I own or run, side by side, each with its last
            status time and Add Status; "Manage Channels ›" opens Channels. */}
        {owned.length > 0 && (
          <View style={{ gap: 8 }}>
            <Row style={{ alignItems: 'flex-end' }}>
              <View style={{ flex: 1 }}>
                <Txt size="lg" weight="800">{t9('st.myChannels')}</Txt>
                <Txt size="xs" muted>{t9('st.myChannelsSub')}</Txt>
              </View>
              <Pressable onPress={() => router.push('/channels?owned=1' as never)} accessibilityRole="link" hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                <Txt size="sm" weight="700" color={BRAND.purple}>{t9('st.manage')}</Txt>
                <Ionicons name="chevron-forward" size={16} color={BRAND.purple} />
              </Pressable>
            </Row>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingVertical: 2, paddingRight: 4 }}>
              {owned.map((c) => {
                const latest = latestOwn(c.id)
                return (
                  <View key={c.id} style={{ width: 128, alignItems: 'center', gap: 4, paddingTop: 12, paddingBottom: 10, paddingHorizontal: 8, borderRadius: 18, backgroundColor: t.colors.glassCard, borderWidth: 1, borderColor: t.colors.glassBorder }}>
                    <Pressable onPress={() => router.push({ pathname: '/channel-status', params: { id: c.id } } as never)} accessibilityRole="button" accessibilityLabel={c.name} style={{ alignItems: 'center', gap: 4 }}>
                      <ChannelBadge size={44} name={c.name} id={c.id} avatarUpdatedAt={c.avatarUpdatedAt} />
                      <Txt size="sm" weight="700" numberOfLines={2} style={{ textAlign: 'center', minHeight: 36 }}>{c.name}</Txt>
                      <Txt size="xs" muted numberOfLines={1}>{latest ? shortTime(latest) : t9('st.noStatus')}</Txt>
                    </Pressable>
                    <View style={{ alignSelf: 'stretch', height: 1, backgroundColor: t.colors.border, marginVertical: 4 }} />
                    <Pressable onPress={() => setChannelCompose({ id: c.id, name: c.name })} accessibilityRole="button" accessibilityLabel={`${t9('st.addStatus')} · ${c.name}`}
                      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 30, paddingHorizontal: 10, borderRadius: 15, backgroundColor: t.colors.accentSoft }, pressed && { opacity: 0.7 }]}>
                      <Ionicons name="camera-outline" size={15} color={BRAND.purple} />
                      <Txt size="xs" weight="700" color={BRAND.purple} numberOfLines={1}>{t9('st.addStatus')}</Txt>
                    </Pressable>
                  </View>
                )
              })}
            </ScrollView>
          </View>
        )}

        {/* Owner's picture: "Recent Updates" with All / Contacts / Channels on the same line (30 Dec: only once there is one). */}
        {anyStatus && <Row style={{ alignItems: 'center', marginTop: 4 }}>
          <Txt size="lg" weight="800" style={{ flex: 1 }}>{t9('st.recent')}</Txt>
          <Row gap={6}>
            {(['all', 'contacts', 'channels'] as StatusFilter[]).map((f) => (
              <Pressable key={f} onPress={() => setFilter(f)} accessibilityRole="tab" accessibilityState={{ selected: filter === f }}
                style={{ minHeight: 30, paddingHorizontal: 12, borderRadius: 15, justifyContent: 'center', backgroundColor: filter === f ? t.colors.primary : t.colors.surfaceAlt, borderWidth: 1, borderColor: filter === f ? t.colors.primary : t.colors.border }}>
                <Txt size="xs" weight="700" color={filter === f ? '#fff' : t.colors.textMuted}>{t9(f === 'all' ? 'st.fAll' : f === 'contacts' ? 'st.fContacts' : 'st.fChannels')}</Txt>
              </Pressable>
            ))}
          </Row>
        </Row>}
        {/* 23 Dec (tester row 20): followed channels' new posts, automatically. */}
        {showChannels && <ChannelUpdates bare />}
        {anyStatus && filter === 'channels' && (channelFeed.data?.length ?? 0) === 0 && <Txt size="sm" muted style={{ textAlign: 'center', paddingVertical: 16 }}>{t9('st.noneHere')}</Txt>}
        {!showContacts ? null : feed.isLoading ? (
          <View style={{ paddingVertical: 40 }}><ActivityIndicator color={t.colors.primary} /></View>
        ) : feed.isError && !feed.data ? (
          <View style={{ height: 260 }}><Empty icon="cloud-offline-outline" title={fx('fxh.loadFailed')} message={fx('fxh.loadFailedHint')} actionTitle={fx('fxh.retry')} onAction={() => void feed.refetch()} /></View>
        ) : groups.length === 0 ? (
          // 30 Dec (owner): with no status at all only "Add status" stays - no picture, Invite or Photo/Video/Text/Voice.
          null
        ) : (
          <>
            {recent.length > 0 && <>
              {sectionHead(lk('lk.st.recent'), () => setAllRecent((v) => !v), allRecent)}
              {allRecent ? recent.map(renderGroup) : ringRow(recent)}
              <View style={{ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 30, borderRadius: 15, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.glassCard }}>
                <Ionicons name="chatbox-ellipses-outline" size={15} color={t.colors.textMuted} />
                <Txt size="sm" muted>{lk('lk.st.tapHint')}</Txt>
              </View>
            </>}
            {seen.length > 0 && <>
              {sectionHead(lk('lk.st.viewed'), () => setAllSeen((v) => !v), allSeen)}
              {allSeen ? seen.map(renderGroup) : ringRow(seen)}
            </>}
            {muted.length > 0 && (
              // Muted updates stay folded away (WhatsApp), one tap shows them.
              <Pressable onPress={() => setShowMuted((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: showMuted }}
                style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 16, backgroundColor: t.colors.glassCard, borderWidth: 1, borderColor: t.colors.border }, pressed && { opacity: 0.8 }]}>
                <Ionicons name="notifications-off-outline" size={20} color={t.colors.textMuted} />
                <View style={{ flex: 1 }}><Txt weight="700" size="md">{lk('lk.st.muted')}</Txt><Txt size="sm" muted>{muted.length === 1 ? lk('lk.st.muted1') : lk('lk.st.mutedN', { n: muted.length })}</Txt></View>
                <Ionicons name={showMuted ? 'chevron-up' : 'chevron-forward'} size={18} color={t.colors.textMuted} />
              </Pressable>
            )}
            {showMuted && muted.map(renderGroup)}
          </>
        )}

        {!anyStatus && <View style={{ alignItems: 'center', marginTop: 2 }}><Button title={lk('lk.st.add')} icon="add" onPress={() => onCompose()} style={{ height: 40, paddingHorizontal: 28, minWidth: 180 }} /></View>}
        <Row gap={6} style={{ justifyContent: 'center' }}>
          <Ionicons name="lock-closed" size={12} color={t.colors.textFaint} />
          <Txt size="xs" faint>{lk('lk.st.encrypted')}</Txt>
        </Row>
        {/* 17 Dec (tester TC20): Channels left the Status tab — they have their own bottom tab. */}
      </View>
    </ScrollView>
    <ComposeStatus visible={!!channelCompose} channel={channelCompose ?? undefined} initialMode="image" onClose={() => setChannelCompose(null)}
      onPosted={() => { const posted = channelCompose?.id; setChannelCompose(null); void channelFeed.refetch(); if (posted) void qc.invalidateQueries({ queryKey: ['channel-status-own', posted] }) }} />
    </View>
  )
}

/** 30 Dec: the newest live status of my channel — from the feed or from the channel's own list (expired ones don't count). */
export function latestLiveStatus(feedLatest: string | null, statuses: { createdAt: string; expiresAt: string }[] | undefined, now: number): string | null {
  let best = feedLatest
  for (const st of statuses ?? []) {
    if (Date.parse(st.expiresAt) <= now) continue
    if (!best || Date.parse(st.createdAt) > Date.parse(best)) best = st.createdAt
  }
  return best
}
