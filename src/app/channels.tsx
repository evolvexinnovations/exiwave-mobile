import { useCallback, useMemo, useRef, useState } from 'react'
import { FlatList, Pressable, View, TextInput, Image, Modal } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { useRouter, useFocusEffect, useLocalSearchParams } from 'expo-router'
import { ownedChannels } from '../features/status/statusFilterModel'
import { useT1229 } from '../core/i18n/extra/tester1229'
import { Ionicons } from '@expo/vector-icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Screen, Txt, Row, Empty, Loader } from '../ui/components'
import { useTheme, BRAND } from '../ui/theme'
import { useLkT, type LkKey } from '../core/i18n/extra/look1221'
import { channelsApi, type Channel } from '../modules/round5'
import { useAuthedImage } from '../hooks/useAvatar'
import { compactCount } from '../features/chat/formatting'
import { useParT } from '../core/i18n/extra/parity'
import { useChannel1202T } from '../core/i18n/extra/channel1202'
import { shortDate } from '../shared/time'
import { useR5T } from '../core/i18n/extra/r1205'
import { useSpT } from '../core/i18n/extra/space1223'
import { useSpacePrefs } from '../features/spaces/spacePrefs'
import { categoryFilter, sortChannels } from '../features/spaces/spaceModel'

// 30 Dec (owner: "also implement my channels in channels"): Following · My Channels · Find channels.
type Tab = 'following' | 'mine' | 'find'

/** Channels (WhatsApp Updates → Channels): ones you follow, a searchable directory, and "Create channel". */
export default function Channels() {
  // 30 Dec (owner): Status → My Channels → "Manage Channels" opens /channels?owned=1 - only the channels you own or run.
  const { owned } = useLocalSearchParams<{ owned?: string }>()
  return <ChannelsScreen ownedOnly={owned === '1'} />
}

/** asTab: shown as the Channels bottom tab (17 Dec TC21) — no back arrow. */
export function ChannelsScreen({ asTab = false, ownedOnly = false }: { asTab?: boolean; ownedOnly?: boolean }) {
  const t9 = useT1229()
  const t = useTheme()
  const par = useParT()
  const router = useRouter()
  // 23 Dec (owner mockup "Channels Settings"): default tab, sort, list / card and Find categories come from the settings.
  const prefs = useSpacePrefs((s) => s.channels)
  const sp = useSpT()
  const [tab, setTab] = useState<Tab>(ownedOnly ? 'mine' : prefs.view)
  const [q, setQ] = useState('')
  const [menu, setMenu] = useState(false)
  const searchRef = useRef<TextInput>(null)
  const cats = categoryFilter(prefs.categories)
  const mine = useQuery({ queryKey: ['channels', 'mine'], queryFn: channelsApi.mine })
  const dir = useQuery({ queryKey: ['channels', 'dir', q.trim(), cats?.join(',') ?? ''], queryFn: () => channelsApi.directory(q.trim(), 0, cats ?? undefined), enabled: tab === 'find' })
  // Coming back to this screen always shows the current list (a channel deleted meanwhile is gone at once).
  useFocusEffect(useCallback(() => { void mine.refetch() }, [mine.refetch])) // eslint-disable-line react-hooks/exhaustive-deps
  const open = (c: Channel) => router.push({ pathname: '/channel/[id]', params: { id: c.id } } as never)
  const qc = useQueryClient()
  async function quickFollow(c: Channel) {
    try { await channelsApi.follow(c.id); void qc.invalidateQueries({ queryKey: ['channels'] }) } catch { /* open screen still works as a fallback */ }
  }
  // 30 Dec (owner): "following channels should not show again in find channels" - Find lists only channels you don't follow yet.
  const mineIds = useMemo(() => new Set((mine.data ?? []).map((c) => c.id)), [mine.data])
  const myOwn = useMemo(() => ownedChannels(mine.data ?? []), [mine.data])
  const data = useMemo(() => (tab === 'mine' ? myOwn : tab === 'following' ? (mine.data ?? []) : (dir.data?.items ?? []).filter((c) => !c.following && !mineIds.has(c.id))), [tab, myOwn, mine.data, dir.data, mineIds])
  const loading = tab !== 'find' ? mine.isLoading : dir.isLoading

  const lk = useLkT()
  // 21 Dec (owner's reference screen): big title, Following / Find pills, a search box, your channels, then
  // "Create your first channel" (until you own one), categories to start or find channels, and an invite card.
  const term = q.trim().toLowerCase()
  const shownData = useMemo(() => sortChannels(tab !== 'find' && term ? data.filter((c) => c.name.toLowerCase().includes(term)) : data, prefs.sort), [tab, term, data, prefs.sort])
  const card = prefs.display === 'card' 
  const ownsOne = (mine.data ?? []).some((c) => c.myRole === 'OWNER' && !c.closedAt)
  const pickCategory = (cat: string) => { setTab('find'); setQ(cat) }
  // 28 Dec (tester row 20): once you follow or own a channel, Following is just your channels — Create channel, the
  // category cards and the invite card show only while it's empty (Create channel stays in ⋮).
  const footer = tab === 'following' && !mine.isLoading && (mine.data ?? []).length === 0 ? (
    <View style={{ gap: 16, paddingTop: 6 }}>
      {/* 23 Dec (tester row 22): Create Channel right below the list (also in ⋮). */}
      <Pressable onPress={() => router.push('/channel-new' as never)} accessibilityRole="button"
        style={({ pressed }) => [{ minHeight: 42, borderRadius: 21, borderWidth: 1.5, borderColor: BRAND.violet, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }, pressed && { opacity: 0.75 }]}>
        <Ionicons name="add" size={20} color={t.colors.text} />
        <Txt weight="800">{sp('sp.ch.menuCreate')}</Txt>
      </Pressable>
      {!ownsOne && <FoundingCard onCreate={() => router.push('/channel-new' as never)} />}
      <Row>
        <Txt size="md" weight="800" style={{ flex: 1 }}>{lk('lk.ch.categories')}</Txt>
        <Pressable onPress={() => { setQ(''); setTab('find') }} hitSlop={8} accessibilityRole="button"><Txt weight="700" color={BRAND.purple}>{lk('lk.seeAll')}</Txt></Pressable>
      </Row>
      {/* 24 Dec (owner): the six categories in 2 lines of 3 (a % width wrapped to 2 per line and left a gap). */}
      {[CATEGORIES.slice(0, 3), CATEGORIES.slice(3, 6)].map((line, li) => (
        <View key={li} style={{ flexDirection: 'row', gap: 10 }}>
          {line.map((c) => (
            <Pressable key={c.key} onPress={() => pickCategory(lk(c.key))} accessibilityRole="button" accessibilityLabel={lk(c.key)}
              style={({ pressed }) => [{ flex: 1, alignItems: 'center', gap: 4, paddingVertical: 10, borderRadius: 16, backgroundColor: t.colors.glassCard, borderWidth: 1, borderColor: t.colors.border }, pressed && { opacity: 0.7 }]}>
              <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: c.tint + '2E', shadowColor: c.tint, shadowOpacity: 0.6, shadowRadius: 8, elevation: 4 }}>
                <Ionicons name={c.icon} size={20} color={c.tint} />
              </View>
              <Txt weight="700" numberOfLines={1}>{lk(c.key)}</Txt>
              <Txt size="xs" muted numberOfLines={1}>{lk('lk.ch.beFirst')}</Txt>
            </Pressable>
          ))}
        </View>
      ))}
      <InviteCard onPress={() => router.push('/invite' as never)} />
    </View>
  ) : null

  return (
    <Screen>
      <Row style={{ paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.sm, paddingBottom: t.spacing.md }} gap={10}>
        {!asTab && <Pressable onPress={() => router.back()} hitSlop={10} accessibilityRole="button"><Ionicons name="chevron-back" size={26} color={t.colors.text} /></Pressable>}
        {/* 23 Dec (owner: Channels looked much bigger than the rest of the app): the same title size as Calls. */}
        <Txt size="xxl" weight="800" style={{ flex: 1, letterSpacing: -0.5 }} accessibilityRole="header">{par('par.ch.title')}</Txt>
        {/* 23 Dec (owner mockup): search and ⋮ (Create Channel, Channels Settings) instead of "+". */}
        {/* 30 Dec (owner): no search icon at the top - the search box below is enough. */}
        <Pressable onPress={() => setMenu(true)} hitSlop={10} accessibilityRole="button" accessibilityLabel={par('par.ch.more')}
          style={{ width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: t.colors.glassBorder, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="ellipsis-vertical" size={18} color={t.colors.text} /></Pressable>
      </Row>
      <Row style={{ paddingHorizontal: t.spacing.lg, paddingBottom: 12, flexWrap: 'wrap' }} gap={8}>
        {(['following', 'mine', 'find'] as const).filter((k) => k !== 'mine' || myOwn.length > 0 || tab === 'mine').map((k) => {
          const on = tab === k
          const label = k === 'mine' ? t9('st.myChannels') : par(k === 'following' ? 'par.ch.following' : 'par.ch.find')
          return (
            <Pressable key={k} collapsable={false} onPress={() => setTab(k)} accessibilityRole="tab" accessibilityState={{ selected: on }}
              style={on ? { borderRadius: 18, shadowColor: BRAND.violet, shadowOpacity: 0.5, shadowRadius: 8, elevation: 4 } : undefined}>
              {on
                ? <LinearGradient colors={t.colors.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ height: 36, paddingHorizontal: 16, borderRadius: 18, justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(216,180,254,0.45)' }}><Txt weight="800" size="sm" color="#fff">{label}</Txt></LinearGradient>
                : <View style={{ height: 36, paddingHorizontal: 16, borderRadius: 18, justifyContent: 'center', borderWidth: 1, borderColor: t.colors.glassBorder, backgroundColor: t.colors.glassCard }}><Txt weight="700" size="sm">{label}</Txt></View>}
            </Pressable>
          )
        })}
      </Row>
      <View style={{ paddingHorizontal: t.spacing.lg, paddingBottom: 6 }}>
        <SearchPill value={q} onChangeText={setQ} placeholder={par('par.ch.search')} inputRef={searchRef} />
      </View>
      {loading ? <Loader /> : (
        <FlatList
          key={card ? 'card' : 'list'}
          data={shownData}
          keyExtractor={(c) => c.id}
          numColumns={card ? 2 : 1}
          columnWrapperStyle={card ? { gap: 10 } : undefined}
          contentContainerStyle={{ paddingHorizontal: t.spacing.lg, paddingBottom: 110, gap: card ? 10 : 0 }}
          renderItem={({ item }) => card
            ? <ChannelCard c={item} onPress={() => open(item)} onFollow={tab === 'find' ? () => void quickFollow(item) : undefined} />
            : <ChannelRow c={item} onPress={() => open(item)} onFollow={tab === 'find' ? () => void quickFollow(item) : undefined} />}
          ListEmptyComponent={tab === 'mine' ? <Empty icon="megaphone-outline" title={par('par.ch.noneFound')} /> : tab === 'find' ? <Empty icon="search-outline" title={cats && !term ? sp('sp.ch.noneInCats') : par('par.ch.noneFound')} /> : null}
          ListFooterComponent={footer}
        />
      )}
      <Modal visible={menu} transparent animationType="fade" onRequestClose={() => setMenu(false)}>
        <Pressable onPress={() => setMenu(false)} style={{ flex: 1, backgroundColor: t.colors.overlay }}>
          <View style={{ position: 'absolute', top: 52, right: 14, minWidth: 220, backgroundColor: t.colors.card, borderRadius: 16, borderWidth: 1, borderColor: t.colors.glassBorder, paddingVertical: 6, elevation: 8 }}>
            {([['add', sp('sp.ch.menuCreate'), '/channel-new'], ['settings-outline', sp('sp.ch.menuSettings'), '/settings/channels']] as const).map(([icon, label, href]) => (
              <Pressable key={href} onPress={() => { setMenu(false); router.push(href as never) }} accessibilityRole="menuitem"
                style={({ pressed }) => [{ paddingHorizontal: 16, paddingVertical: 13 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                <Row gap={14}><Ionicons name={icon} size={20} color={t.colors.text} /><Txt weight="600">{label}</Txt></Row>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </Screen>
  )
}

const CATEGORIES: { key: LkKey; icon: keyof typeof Ionicons.glyphMap; tint: string }[] = [
  { key: 'lk.cat.tech', icon: 'laptop-outline', tint: '#818CF8' },
  { key: 'lk.cat.news', icon: 'newspaper-outline', tint: '#FB923C' },
  { key: 'lk.cat.sports', icon: 'football', tint: '#22C55E' },
  { key: 'lk.cat.movies', icon: 'film', tint: '#F472B6' },
  { key: 'lk.cat.music', icon: 'musical-notes', tint: '#A855F7' },
  { key: 'lk.cat.comedy', icon: 'happy-outline', tint: '#FACC15' }
]

/** Search box shaped like the reference: a rounded pill with a purple outline and a magnifier. */
export function SearchPill({ value, onChangeText, placeholder, inputRef }: { value: string; onChangeText: (s: string) => void; placeholder: string; inputRef?: React.Ref<TextInput> }) {
  const t = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 42, borderRadius: 21, paddingHorizontal: 14, backgroundColor: t.colors.glassCard, borderWidth: 1, borderColor: t.colors.glassBorder }}>
      <Ionicons name="search" size={18} color={t.colors.textMuted} />
      <TextInput ref={inputRef} value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={t.colors.textMuted} autoCapitalize="none" returnKeyType="search"
        accessibilityLabel={placeholder} style={{ flex: 1, color: t.colors.text, fontSize: t.font.md, paddingVertical: 0 }} />
    </View>
  )
}

/** "Create your first channel" — the big glowing card from the reference. */
function FoundingCard({ onCreate }: { onCreate: () => void }) {
  const t = useTheme()
  const lk = useLkT()
  return (
    <LinearGradient colors={['#1E0B4A', '#3B0F7A', '#1A0838']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
      style={{ borderRadius: 18, padding: 14, borderWidth: 1, borderColor: t.colors.glassBorder, overflow: 'hidden' }}>
      <View style={{ position: 'absolute', right: -10, top: 30, width: 110, height: 110, borderRadius: 55, backgroundColor: 'rgba(168,85,247,0.25)' }} />
      <View style={{ position: 'absolute', right: 16, top: 46, alignItems: 'center' }}>
        <View style={{ width: 62, height: 62, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(124,58,237,0.55)', borderWidth: 1, borderColor: 'rgba(216,180,254,0.5)', shadowColor: BRAND.violet, shadowOpacity: 0.8, shadowRadius: 12, elevation: 6 }}>
          <Ionicons name="megaphone" size={34} color="#E9D5FF" />
        </View>
        <View style={{ position: 'absolute', bottom: -10, right: -8, width: 26, height: 26, borderRadius: 13, backgroundColor: '#F59E0B', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#FDE68A' }}>
          <Ionicons name="ribbon" size={14} color="#fff" />
        </View>
      </View>
      <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(216,180,254,0.5)', backgroundColor: 'rgba(124,58,237,0.35)' }}>
        <Ionicons name="trophy" size={13} color="#FCD34D" />
        <Txt size="xs" weight="800" color="#fff">{lk('lk.ch.founding')}</Txt>
      </View>
      <Txt size="lg" weight="800" color="#fff" style={{ marginTop: 10, maxWidth: '72%' }}>{lk('lk.ch.firstTitle')}</Txt>
      <Txt size="sm" color="#D8D2F5" style={{ marginTop: 4, maxWidth: '70%' }}>{lk('lk.ch.firstBody')}</Txt>
      <Pressable onPress={onCreate} accessibilityRole="button" style={({ pressed }) => [{ alignSelf: 'flex-start', marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 6, height: 38, paddingHorizontal: 16, borderRadius: 19, backgroundColor: '#fff', shadowColor: '#fff', shadowOpacity: 0.25, shadowRadius: 8, elevation: 4 }, pressed && { opacity: 0.85 }]}>
        <Ionicons name="add" size={18} color={BRAND.violet} />
        <Txt weight="800" size="sm" color={BRAND.violet}>{lk('lk.ch.create')}</Txt>
      </Pressable>
    </LinearGradient>
  )
}

/** "Invite friends to ExiWave" card (opens the invite screen with the QR code and share link). */
export function InviteCard({ onPress }: { onPress: () => void }) {
  const t = useTheme()
  const lk = useLkT()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 16, backgroundColor: t.colors.glassCard, borderWidth: 1, borderColor: t.colors.glassBorder }, pressed && { opacity: 0.8 }]}>
      <LinearGradient colors={t.colors.accentGradient} style={{ width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="people" size={20} color="#fff" /></LinearGradient>
      <View style={{ flex: 1 }}>
        <Txt weight="800" size="md">{lk('lk.invite.title')}</Txt>
        <Txt size="sm" muted numberOfLines={1}>{lk('lk.invite.body')}</Txt>
      </View>
      <LinearGradient colors={t.colors.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 34, paddingHorizontal: 14, borderRadius: 17 }}>
        <Txt size="sm" weight="800" color="#fff">{lk('lk.invite.btn')}</Txt>
        <Ionicons name="chevron-forward" size={16} color="#fff" />
      </LinearGradient>
    </Pressable>
  )
}

/** A channel's round badge: glowing purple circle with its first letter (the radio icon when there's no name). */
export function ChannelBadge({ size = 46, name, id, avatarUpdatedAt }: { size?: number; name?: string; id?: string; avatarUpdatedAt?: string | null }) {
  const t = useTheme()
  const letter = name?.trim().charAt(0).toUpperCase()
  // 23 Dec: a channel photo (Create Channel) replaces the letter.
  const photo = useAuthedImage(id && avatarUpdatedAt ? `ch:${id}` : null, avatarUpdatedAt, () => channelsApi.avatarImage(id!))
  if (photo) return <Image source={{ uri: photo }} style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: 'rgba(216,180,254,0.4)' }} accessibilityIgnoresInvertColors />
  return (
    <LinearGradient colors={t.colors.accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
      style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'rgba(216,180,254,0.4)' }}>
      {letter ? <Txt weight="800" color="#fff" style={{ fontSize: size * 0.42, lineHeight: size * 0.52 }}>{letter}</Txt> : <Ionicons name="radio" size={size * 0.46} color="#fff" />}
    </LinearGradient>
  )
}

function ChannelRow({ c, onPress, onFollow }: { c: Channel; onPress: () => void; onFollow?: () => void }) {
  const t = useTheme()
  const sp = useSpT()
  const par = useParT()
  const r5 = useR5T()
  const c12 = useChannel1202T()
  // 23 Dec (owner mockup "Channels List"): each channel on its own card — photo, name + badge, followers, ›.
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ marginBottom: 8, paddingVertical: 10, paddingHorizontal: 10, borderRadius: 14, borderWidth: 1, borderColor: t.colors.glassBorder, backgroundColor: t.colors.glassCard }, pressed && { opacity: 0.7 }]}>
      <Row gap={12}>
        <ChannelBadge size={50} name={c.name} id={c.id} avatarUpdatedAt={c.avatarUpdatedAt} />
        <View style={{ flex: 1 }}>
          <Row gap={6}>
            <Txt weight="800" size="lg" numberOfLines={1} style={{ flexShrink: 1 }}>{c.name}</Txt>
            {c.verified && <Ionicons name="checkmark-circle" size={18} color="#3B82F6" accessibilityLabel={par('par.ch.verified')} />}
            {c.muted && <Ionicons name="volume-mute" size={13} color={t.colors.textFaint} />}
          </Row>
          <Txt muted numberOfLines={1}>{c.followers === 1 ? r5('r5.ch.follower1') : par('par.ch.followers', { n: compactCount(c.followers) })}</Txt>
        </View>
        {c.closedAt ? <Txt size="xs" weight="700" color={t.colors.danger}>{c12('c12.closed')}</Txt>
          : c.myRole ? <Txt size="xs" weight="700" color={t.colors.primary}>{par(c.myRole === 'OWNER' ? 'par.ch.owner' : 'par.ch.admin')}</Txt>
          : onFollow && !c.following && c.followPolicy === 'INVITE' ? <Txt size="xs" weight="700" muted>{sp('sp.ch.inviteOnly')}</Txt>
          // 8 Dec (owner): a direct Follow pill on the row in Find.
          : onFollow && !c.following ? <Pressable onPress={(e) => { e.stopPropagation(); onFollow() }} accessibilityRole="button" hitSlop={8}
              style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14, backgroundColor: t.colors.primary }}>
              <Txt size="xs" weight="800" color="#fff">{par('par.ch.follow')}</Txt>
            </Pressable> : null}
        <Ionicons name="chevron-forward" size={18} color={t.colors.textMuted} />
      </Row>
    </Pressable>
  )
}

/** 23 Dec (Channels settings → Display Style → Card View): a channel as a tile in a 2-column grid. */
function ChannelCard({ c, onPress, onFollow }: { c: Channel; onPress: () => void; onFollow?: () => void }) {
  const t = useTheme()
  const par = useParT()
  const sp = useSpT()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={c.name}
      style={({ pressed }) => [{ flex: 1, alignItems: 'center', gap: 6, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: t.colors.glassBorder, backgroundColor: t.colors.glassCard }, pressed && { opacity: 0.7 }]}>
      <ChannelBadge size={58} name={c.name} id={c.id} avatarUpdatedAt={c.avatarUpdatedAt} />
      <Row gap={4} style={{ maxWidth: '100%' }}>
        <Txt weight="800" numberOfLines={1} style={{ flexShrink: 1 }}>{c.name}</Txt>
        {c.verified && <Ionicons name="checkmark-circle" size={16} color="#3B82F6" accessibilityLabel={par('par.ch.verified')} />}
      </Row>
      <Txt size="xs" muted numberOfLines={1}>{c.followers === 1 ? sp('sp.ch.follower1') : sp('sp.ch.followers', { n: compactCount(c.followers) })}</Txt>
      {c.myRole ? <Txt size="xs" weight="700" color={t.colors.primary}>{par(c.myRole === 'OWNER' ? 'par.ch.owner' : 'par.ch.admin')}</Txt>
        : onFollow && !c.following && c.followPolicy === 'INVITE' ? <Txt size="xs" weight="700" muted>{sp('sp.ch.inviteOnly')}</Txt>
        : onFollow && !c.following ? (
          <Pressable onPress={(e) => { e.stopPropagation(); onFollow() }} accessibilityRole="button" hitSlop={8} style={{ paddingHorizontal: 14, paddingVertical: 5, borderRadius: 14, backgroundColor: t.colors.primary }}>
            <Txt size="xs" weight="800" color="#fff">{par('par.ch.follow')}</Txt>
          </Pressable>
        ) : null}
    </Pressable>
  )
}
