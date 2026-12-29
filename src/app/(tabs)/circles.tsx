import { useState } from 'react'
import { View, FlatList, Pressable, TextInput, Alert, RefreshControl, ActivityIndicator, ScrollView } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, IconButton, Empty } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { circlesApi } from '../../modules/circles'
import type { CircleKind, CircleView, Sector } from '../../modules/types'
import { SECTORS, SECTOR_COLOR } from '../../features/communities/sectors'
import { useCvT, type CvKey } from '../../core/i18n/extra/communityx'
import { errorMessage } from '../../shared/errors'
import { useCmT } from '../../core/i18n/extra/community1130'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { optionsAlert } from '../../ui/OptionsAlert'
import { CommunityRow, CirclesBanner, CircleListCard, CreateCircleFab, CommunityForm, uploadCommunityImages, failAlert, type FormResult } from '../../features/communities/CommunityUi'

/**
 * Communities (TC-247): a clean list of cards — cover, photo, name, short description, groups and members,
 * Open (or Join for an invitation). Create needs a name, description, photo and cover only: no sector, no
 * verification. Search runs on the server, over communities I belong to or am invited to.
 */
export default function CommunitiesScreen() {
  const params = useLocalSearchParams<{ create?: string; kind?: string }>()
  const t = useTheme()
  const cm = useCmT()
  const router = useRouter()
  const qc = useQueryClient()
  const [creating, setCreating] = useState(() => params.create === '1')
  const [submitting, setSubmitting] = useState(false)
  const [progress, setProgress] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [joining, setJoining] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  // Sector / verified filters (from the verification work) stay available behind the filter button.
  const cv = useCvT()
  const [showFilters, setShowFilters] = useState(false)
  const [sector, setSector] = useState<Sector | undefined>(undefined)
  const [verified, setVerified] = useState<'all' | 'verified' | 'unverified'>('all')
  const filtering = q.trim().length > 0 || !!sector || verified !== 'all'
  const all = useQuery({ queryKey: ['circles'], queryFn: async () => (await circlesApi.mine('ACTIVE', 0, 100)).items })
  const found = useQuery({ queryKey: ['circles', 'search', q.trim(), sector, verified], queryFn: async () => (await circlesApi.search({ q: q.trim(), sector, verified, size: 100 })).items.filter((c) => c.myState === 'ACTIVE'), enabled: filtering, placeholderData: keepPreviousData })
  const mine = filtering ? found : all
  const invited = useQuery({ queryKey: ['circles', 'invited'], queryFn: async () => (await circlesApi.mine('INVITED', 0, 50)).items })

  const open = (c: CircleView) => router.push({ pathname: '/circle/[id]', params: { id: c.id } })
  async function join(c: CircleView) {
    setJoining(c.id)
    try { await circlesApi.accept(c.id); await qc.invalidateQueries({ queryKey: ['circles'] }); open(c) }
    catch (e) { failAlert(cm, e) } finally { setJoining(null) }
  }
  async function refresh() {
    setRefreshing(true)
    await Promise.all([mine.refetch(), invited.refetch()]).catch(() => {})
    setRefreshing(false)
  }
  async function create(r: FormResult) {
    setSubmitting(true); setProgress(cm('cm.creating'))
    try {
      // kind: older servers still require it ("Some fields are invalid"); newer ones default it to OTHER.
      // 21 Dec: the Circle tab's Family / Work / Friends tiles open this with ?kind=…
      const kind: CircleKind = params.kind === 'FAMILY' || params.kind === 'FRIENDS' ? params.kind : 'OTHER'
      const c = await circlesApi.create({ ...r.details, kind })
      const failed = await uploadCommunityImages(c.id, r, setProgress, cm)
      await qc.invalidateQueries({ queryKey: ['circles'] })
      setCreating(false)
      if (failed.length) Alert.alert(cm('cm.new'), cm('cm.imageFailed'))
      open(c)
    } catch (e) { failAlert(cm, e) } finally { setSubmitting(false); setProgress(null) }
  }
  // 17 Dec (TC36): the ⋮ on a card — open it, or leave it (the owner can't leave their own circle).
  function cardMenu(c: CircleView) {
    const buttons: Parameters<typeof optionsAlert>[2] = [{ text: cm('cm.open'), onPress: () => open(c) }]
    if (c.myRole && c.myRole !== 'OWNER') buttons.push({ text: cm('cm.leave'), style: 'destructive', onPress: () => {
      Alert.alert(cm('cm.leave'), cm('cm.leaveQ', { name: c.name }), [{ text: cm('cm.cancel'), style: 'cancel' }, { text: cm('cm.leave'), style: 'destructive', onPress: async () => {
        try { await circlesApi.leave(c.id); await qc.invalidateQueries({ queryKey: ['circles'] }) } catch (e) { failAlert(cm, e) }
      } }], { cancelable: true })
    } })
    buttons.push({ text: cm('cm.cancel'), style: 'cancel' })
    optionsAlert(c.name, undefined, buttons)
  }
  const insets = useSafeAreaInsets()
  const goBack = () => { if (router.canGoBack()) router.back(); else router.replace('/(tabs)') }
  const invites = invited.data ?? []

  return (
    <Screen>
      <Row style={{ paddingHorizontal: 12, paddingVertical: 10, gap: 4 }}>
        <IconButton name="chevron-back" onPress={goBack} />
        <Txt size="xxl" weight="800" style={{ flex: 1 }}>{cm('cm.title')}</Txt>
      </Row>
      {/* 17 Dec (owner's Circle UI): soft banner with the people picture. */}
      <CirclesBanner />

      {/* Outside the list so the keyboard never closes while results load. */}
      <View style={{ paddingHorizontal: 16, marginBottom: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, height: 50, borderRadius: 25, paddingHorizontal: 16, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border }}>
          <Ionicons name="search" size={17} color={t.colors.textFaint} />
          <TextInput value={q} onChangeText={setQ} placeholder={cm('cm.search')} placeholderTextColor={t.colors.textFaint} accessibilityLabel={cm('cm.search')}
            style={{ flex: 1, color: t.colors.text, fontSize: 15, paddingVertical: 0 }} />
          {mine.isFetching && filtering && <ActivityIndicator size="small" color={t.colors.textFaint} />}
          {!!q && <Pressable onPress={() => setQ('')} hitSlop={10} accessibilityRole="button"><Ionicons name="close-circle" size={17} color={t.colors.textFaint} /></Pressable>}
        </View>
        {/* The filter is its own round button beside the search (owner's Circle UI). */}
        <Pressable onPress={() => setShowFilters((v) => !v)} hitSlop={6} accessibilityRole="button" accessibilityState={{ expanded: showFilters }}
          style={{ width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center', backgroundColor: sector || verified !== 'all' ? t.colors.primary : t.colors.surface, borderWidth: 1, borderColor: t.colors.border }}>
          <Ionicons name="options-outline" size={22} color={sector || verified !== 'all' ? '#fff' : t.colors.text} />
        </Pressable>
        </View>
        {showFilters && (
          <View style={{ gap: 8, marginTop: 10 }}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
              <Chip label={cv('cv.allSectors')} on={!sector} onPress={() => setSector(undefined)} />
              {SECTORS.map((s) => <Chip key={s} label={cv(`cv.sector.${s}` as CvKey)} on={sector === s} color={SECTOR_COLOR[s]} onPress={() => setSector(sector === s ? undefined : s)} />)}
            </ScrollView>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {(['all', 'verified', 'unverified'] as const).map((v) => <Chip key={v} label={cv(v === 'all' ? 'cv.all' : v === 'verified' ? 'cv.verifiedOnly' : 'cv.unverifiedOnly')} on={verified === v} onPress={() => setVerified(v)} />)}
            </View>
          </View>
        )}
      </View>

      {mine.isLoading && !mine.data ? (
        <View style={{ paddingTop: 40 }}><ActivityIndicator color={t.colors.primary} /></View>
      ) : mine.isError && !mine.data ? (
        <Empty icon="cloud-offline-outline" title={cm('cm.loadFailed')} message={errorMessage(mine.error)} actionTitle={cm('cm.retry')} onAction={() => void mine.refetch()} />
      ) : (
        <FlatList
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={t.colors.primary} />}
          data={mine.data ?? []}
          keyExtractor={(c) => c.id}
          contentContainerStyle={{ paddingBottom: 110 }}
          ListHeaderComponent={
            <View collapsable={false}>
              {/* 17 Dec (TC36): "Create circle" is the floating + button now. */}
              {!filtering && invites.length > 0 && (
                <>
                  <Txt weight="800" size="sm" color={t.colors.textMuted} style={{ paddingHorizontal: 20, marginTop: 12, marginBottom: 4 }}>{cm('cm.invitations').toUpperCase()}</Txt>
                  {invites.map((c) => <CommunityRow key={c.id} circle={c} onPress={() => void join(c)} actionTitle={cm('cm.join')} onAction={() => void join(c)} busy={joining === c.id} />)}
                </>
              )}
              {(mine.data?.length ?? 0) > 0 && <Txt weight="800" size="sm" color={t.colors.textMuted} style={{ paddingHorizontal: 20, marginTop: 12, marginBottom: 4 }}>{cm('cm.mine').toUpperCase()}</Txt>}
            </View>
          }
          // 6 Dec redesign: each community as a block — Announcements and its groups under it (WhatsApp-style);
          // search results stay compact rows.
          // 17 Dec (TC36): dashboard cards (cover, photo, name, role, counts, ⋮); search results stay compact rows.
          renderItem={({ item }) => <CircleListCard circle={item} onPress={() => open(item)} onMenu={() => cardMenu(item)} />}
          ListEmptyComponent={filtering
            ? (mine.isFetching ? <View style={{ paddingTop: 30 }}><ActivityIndicator color={t.colors.primary} /></View> : <View style={{ height: 220 }}><Empty icon="search-outline" title={cm('cm.noResults')} /></View>)
            : invites.length ? null : <View style={{ height: 300 }}><Empty icon="people-circle-outline" title={cm('cm.empty.title')} message={cm('cm.empty.body')} actionTitle={cm('cm.create')} onAction={() => setCreating(true)} /></View>}
        />
      )}
      <CreateCircleFab onPress={() => setCreating(true)} bottom={insets.bottom + 22} />
      <CommunityForm visible={creating} onClose={() => { if (!submitting) setCreating(false) }} onSubmit={(r) => void create(r)} submitting={submitting} progress={progress} />
    </Screen>
  )
}

function Chip({ label, on, onPress, color }: { label: string; on: boolean; onPress: () => void; color?: string }) {
  const t = useTheme()
  const bg = on ? (color ?? t.colors.primary) : t.colors.surface
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}
      style={{ height: 32, paddingHorizontal: 12, borderRadius: 16, justifyContent: 'center', backgroundColor: bg, borderWidth: 1, borderColor: on ? bg : t.colors.border }}>
      <Txt size="sm" weight="600" color={on ? '#fff' : t.colors.textMuted} numberOfLines={1}>{label}</Txt>
    </Pressable>
  )
}
