import { useState } from 'react'
import { View, FlatList, Pressable, ScrollView, TextInput, RefreshControl } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Header, Txt, Loader, Empty } from '../../../ui/components'
import { useTheme } from '../../../ui/theme'
import { reviewApi, verificationApi } from '../../../modules/circles'
import { useCvT, type CvKey } from '../../../core/i18n/extra/communityx'
import { errorMessage } from '../../../shared/errors'
import { longDate } from '../../../shared/time'
import type { RequestStatus, Sector } from '../../../modules/types'
import { SECTORS, SECTOR_COLOR } from '../../../features/communities/sectors'
import { SectorChip } from '../../../features/communities/SectorBadge'

const STATUSES: RequestStatus[] = ['PENDING', 'NEEDS_INFO', 'APPROVED', 'REJECTED', 'WITHDRAWN']
const SINCE = [{ key: 'any', days: 0 }, { key: '7', days: 7 }, { key: '30', days: 30 }] as const

/** Reviewer dashboard: live counts from the database and the request queue. The server checks the role on every call. */
export default function VerificationAdmin() {
  const t = useTheme()
  const cv = useCvT()
  const router = useRouter()
  const roles = useQuery({ queryKey: ['verification', 'roles'], queryFn: verificationApi.roles })
  const [status, setStatus] = useState<RequestStatus>('PENDING')
  const [sector, setSector] = useState<Sector | undefined>()
  const [since, setSince] = useState<number>(0)
  const [q, setQ] = useState('')
  const summary = useQuery({ queryKey: ['verification', 'summary'], queryFn: reviewApi.summary, enabled: !!roles.data?.reviewer })
  const queue = useQuery({
    queryKey: ['verification', 'queue', status, sector, since, q.trim()],
    queryFn: () => reviewApi.queue({ status, sector, q: q.trim(), from: since ? new Date(Date.now() - since * 86400_000).toISOString() : undefined }),
    enabled: !!roles.data?.reviewer
  })
  const back = () => (router.canGoBack() ? router.back() : router.replace('/settings'))

  if (roles.isLoading) return <Screen><Header title={cv('cv.review')} onBack={back} /><Loader /></Screen>
  if (!roles.data?.reviewer) return <Screen><Header title={cv('cv.review')} onBack={back} /><Empty icon="lock-closed-outline" title={cv('cv.adminOnly')} /></Screen>

  const s = summary.data
  const stats: { k: CvKey; n: number | undefined; color?: string }[] = [
    { k: 'cv.total', n: s?.totalCommunities }, { k: 'cv.pending', n: s?.pendingRequests, color: '#F59E0B' }, { k: 'cv.needsInfo', n: s?.needsInfo },
    { k: 'cv.verified', n: s?.verified, color: '#16A34A' }, { k: 'cv.unverified', n: s?.unverified }, { k: 'cv.rejected', n: s?.rejectedRequests },
    { k: 'cv.suspended', n: s?.suspended }, { k: 'cv.revoked', n: s?.revoked }, { k: 'cv.expired', n: s?.expired }
  ]
  return (
    <Screen>
      <Header title={cv('cv.review')} subtitle={roles.data.admin ? 'Admin' : undefined} onBack={back} />
      <FlatList
        data={queue.data?.items ?? []}
        keyExtractor={(i) => i.id}
        refreshControl={<RefreshControl refreshing={queue.isRefetching} onRefresh={() => { void summary.refetch(); void queue.refetch() }} tintColor={t.colors.primary} />}
        ListHeaderComponent={
          <View style={{ padding: t.spacing.lg, gap: 12 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {stats.map((x) => (
                <View key={x.k} style={{ width: '31%', padding: 10, borderRadius: 12, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border }}>
                  <Txt size="xl" weight="800" color={x.color}>{x.n ?? '–'}</Txt>
                  <Txt size="xs" muted numberOfLines={1}>{cv(x.k)}</Txt>
                </View>
              ))}
            </View>
            {s && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {SECTORS.map((sec) => <Txt key={sec} size="xs" muted>{cv(`cv.sector.${sec}` as CvKey)}: <Txt size="xs" weight="700" color={SECTOR_COLOR[sec]}>{s.bySector[sec] ?? 0}</Txt>  </Txt>)}
                <Txt size="xs" muted>{cv('cv.unclassified')}: {s.bySector.UNCLASSIFIED ?? 0}</Txt>
              </View>
            )}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 42, borderRadius: 21, paddingHorizontal: 14, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border }}>
              <Ionicons name="search" size={17} color={t.colors.textFaint} />
              <TextInput value={q} onChangeText={setQ} placeholder={cv('cv.organization')} placeholderTextColor={t.colors.textFaint} style={{ flex: 1, color: t.colors.text, fontSize: 15, paddingVertical: 0 }} />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {STATUSES.map((st) => <Chip key={st} label={cv(`cv.req.${st}` as CvKey)} on={status === st} onPress={() => setStatus(st)} />)}
            </ScrollView>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              <Chip label={cv('cv.allSectors')} on={!sector} onPress={() => setSector(undefined)} />
              {SECTORS.map((sec) => <Chip key={sec} label={cv(`cv.sector.${sec}` as CvKey)} on={sector === sec} color={SECTOR_COLOR[sec]} onPress={() => setSector(sector === sec ? undefined : sec)} />)}
            </ScrollView>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {SINCE.map((x) => <Chip key={x.key} label={x.days ? `${x.days}d` : cv('cv.all')} on={since === x.days} onPress={() => setSince(x.days)} />)}
            </View>
            <Txt weight="700" muted size="sm">{cv('cv.queue')}</Txt>
          </View>
        }
        renderItem={({ item }) => (
          <Pressable onPress={() => router.push({ pathname: '/admin/verification/[id]', params: { id: item.id } })} accessibilityRole="button"
            style={({ pressed }) => [{ marginHorizontal: t.spacing.lg, marginBottom: 8, padding: 12, borderRadius: 14, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border, gap: 4 }, pressed && { opacity: 0.8 }]}>
            <Txt weight="700" numberOfLines={1}>{item.orgName}</Txt>
            <Txt size="sm" muted numberOfLines={1}>{item.circleName} · {cv(`cv.level.${item.requestedLevel}` as CvKey)}</Txt>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <SectorChip sector={item.sector} size="xs" />
              <Txt size="xs" muted>{item.evidenceCount} {cv('cv.docs')}{item.submittedAt ? ` · ${longDate(item.submittedAt)}` : ''}</Txt>
            </View>
          </Pressable>
        )}
        ListEmptyComponent={queue.isLoading ? <Loader /> : queue.error ? <Txt style={{ padding: 20 }}>{errorMessage(queue.error)}</Txt> : <View style={{ height: 160 }}><Empty icon="checkmark-done-outline" title={cv('cv.noResults')} /></View>}
      />
    </Screen>
  )
}

function Chip({ label, on, onPress, color }: { label: string; on: boolean; onPress: () => void; color?: string }) {
  const t = useTheme()
  const bg = on ? (color ?? t.colors.primary) : t.colors.surface
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }} style={{ height: 34, paddingHorizontal: 12, borderRadius: 17, justifyContent: 'center', backgroundColor: bg, borderWidth: 1, borderColor: on ? bg : t.colors.border }}>
      <Txt size="sm" weight="600" color={on ? '#fff' : t.colors.textMuted}>{label}</Txt>
    </Pressable>
  )
}
