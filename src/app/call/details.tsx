import { View, ScrollView, Pressable, Alert } from 'react-native'
import { useR5T } from '../../core/i18n/extra/r1205'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Screen, Txt, Header, Empty, Loader, Card, Divider } from '../../ui/components'
import { PeerAvatar } from '../../ui/PhotoAvatar'
import { useTheme, BRAND } from '../../ui/theme'
import { callsApi } from '../../modules/calls'
import { useAuthStore } from '../../core/auth/authStore'
import { useCallStore } from '../../core/calls/callStore'
import { useCallerIdentity } from '../../features/calls/callerIdentity'
import { isMissedCall } from '../../features/calls/callHistory'
import { callDirection, callDurationSec, callOutcome, formatDuration } from '../../features/calls/r1116CallModel'
import { shortDate, clockTime } from '../../shared/time'
import { useRCallT, type RCallKey } from '../../core/i18n/extra/r1116Call'
import type { CallView } from '../../modules/types'
import { VerifiedMark, BADGE_SIZE } from '../../features/verified/VerifiedBadge'

/** Calls tab → tap a call: who, voice/video, incoming/outgoing/missed, date, time, duration (h / min / s). */
export default function CallDetails() {
  const { id, ids } = useLocalSearchParams<{ id: string; ids?: string }>()
  const router = useRouter()
  const rc = useRCallT()
  const qc = useQueryClient()
  // The Calls tab already has the call in its list; ask the server only if it doesn't (deep link, refresh).
  const cached = (qc.getQueryData<CallView[]>(['calls']) ?? []).find((c) => c.id === id)
  const q = useQuery({ queryKey: ['call', id], queryFn: () => callsApi.get(id!), enabled: !!id && !cached, initialData: cached })
  const c = q.data
  const back = () => { if (router.canGoBack()) router.back(); else router.replace('/(tabs)/calls' as never) }
  if (!c && q.isLoading) return <Screen><Header title={rc('rcall.details.title')} onBack={back} /><Loader /></Screen>
  if (!c) return <Screen><Header title={rc('rcall.details.title')} onBack={back} /><Empty icon="call-outline" title={rc('rcall.notFound')} /></Screen>
  // A grouped "Missed call (2)" row: every call in the group, newest first.
  const all = ids ? (qc.getQueryData<CallView[]>(['calls']) ?? []).filter((x) => ids.split(',').includes(x.id)) : []
  return <Details c={c} onBack={back} group={all.length > 1 ? all : []} />
}

function Details({ c, onBack, group }: { c: CallView; onBack: () => void; group: CallView[] }) {
  const t = useTheme()
  const rc = useRCallT()
  const router = useRouter()
  const myId = useAuthStore((s) => s.userId)
  const startCall = useCallStore((s) => s.startOutgoing)
  const r5 = useR5T()
  const qc = useQueryClient()
  const peer = c.callerId === myId ? c.calleeId : c.callerId
  const who = useCallerIdentity(peer)
  const missed = isMissedCall(c)
  const dir = callDirection(c, missed)
  const outcome = callOutcome(c)
  const secs = callDurationSec(c)
  const duration = secs === null ? rc('rcall.notConnected') : formatDuration(secs, { h: rc('rcall.dur.h'), m: rc('rcall.dur.m'), s: rc('rcall.dur.s') })
  const dirKey: Record<typeof dir, RCallKey> = { incoming: 'rcall.incoming', outgoing: 'rcall.outgoing', missed: 'rcall.missed' }
  const dirIcon = dir === 'outgoing' ? 'arrow-up-outline' : 'arrow-down-outline'
  const tint = dir === 'missed' ? t.colors.danger : t.colors.textMuted
  const rows: { icon: keyof typeof Ionicons.glyphMap; label: string; value: string; color?: string }[] = [
    { icon: c.media === 'VIDEO' ? 'videocam-outline' : 'call-outline', label: rc('rcall.type'), value: rc(c.media === 'VIDEO' ? 'rcall.videoCall' : 'rcall.voiceCall') },
    { icon: dirIcon, label: rc('rcall.direction'), value: rc(dirKey[dir]), color: dir === 'missed' ? t.colors.danger : undefined },
    ...(outcome ? [{ icon: 'information-circle-outline' as const, label: rc('rcall.status'), value: rc(`rcall.out.${outcome}` as RCallKey) }] : []),
    { icon: 'calendar-outline', label: rc('rcall.date'), value: shortDate(c.createdAt) },
    { icon: 'time-outline', label: rc('rcall.time'), value: clockTime(c.createdAt) },
    { icon: 'hourglass-outline', label: rc('rcall.duration'), value: duration }
  ]
  return (
    <Screen>
      <Header title={rc('rcall.details.title')} onBack={onBack} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.lg }}>
        <View style={{ alignItems: 'center', gap: 8 }}>
          <PeerAvatar name={who.title} id={peer} size={88} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%' }}>
            <Txt size="xl" weight="800" numberOfLines={1} style={{ flexShrink: 1 }}>{who.title}</Txt>
            <VerifiedMark userId={peer} size={BADGE_SIZE.profile} />
          </View>
          {!!who.subtitle && <Txt size="sm" muted numberOfLines={1}>{who.subtitle}</Txt>}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name={dirIcon} size={14} color={tint} />
            <Ionicons name={c.media === 'VIDEO' ? 'videocam' : 'call'} size={13} color={tint} />
            <Txt size="sm" color={tint}>{rc(dirKey[dir])} · {rc(c.media === 'VIDEO' ? 'rcall.videoCall' : 'rcall.voiceCall')}</Txt>
          </View>
        </View>
        <Card>
          {rows.map((r, i) => (
            <View key={r.label}>
              {i > 0 && <Divider />}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 }}>
                <Ionicons name={r.icon} size={20} color={t.colors.textMuted} />
                <Txt muted style={{ flex: 1 }}>{r.label}</Txt>
                <Txt weight="700" color={r.color} style={{ flexShrink: 1, textAlign: 'right' }}>{r.value}</Txt>
              </View>
            </View>
          ))}
        </Card>
        {group.length > 1 && (
          <Card>
            <Txt weight="800" style={{ paddingBottom: 4 }}>{rc('rcall.allCalls').replace('{n}', String(group.length))}</Txt>
            {group.map((g, i) => (
              <View key={g.id}>
                {i > 0 && <Divider />}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }}>
                  <Ionicons name={g.media === 'VIDEO' ? 'videocam-outline' : 'call-outline'} size={18} color={t.colors.danger} />
                  <Txt style={{ flex: 1 }}>{shortDate(g.createdAt)}</Txt>
                  <Txt weight="700">{clockTime(g.createdAt)}</Txt>
                </View>
              </View>
            ))}
          </Card>
        )}
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 14 }}>
          <Action icon="call" label={rc('rcall.callVoice')} onPress={() => void startCall(peer, 'AUDIO')} />
          <Action icon="videocam" label={rc('rcall.callVideo')} onPress={() => void startCall(peer, 'VIDEO')} />
          <Action icon="chatbubble-ellipses" label={rc('rcall.message')} onPress={() => router.push({ pathname: '/chat/[id]', params: { id: peer, kind: 'direct' } } as never)} />
        </View>
        {/* 5 Dec (owner): delete this call (or the whole "Missed call (n)" group) from my call log. */}
        {c.state === 'ENDED' && (
          <Pressable onPress={() => {
            const ids = group.length > 1 ? group.map((x) => x.id) : [c.id]
            Alert.alert(ids.length === 1 ? r5('r5.cl.ask1') : r5('r5.cl.askN', { n: ids.length }), r5('r5.cl.hint'), [
              { text: r5('r5.cl.cancel'), style: 'cancel' },
              { text: r5('r5.cl.delete'), style: 'destructive', onPress: () => {
                callsApi.deleteFromLog(ids)
                  .then(async () => { await qc.invalidateQueries({ queryKey: ['calls'] }); onBack() })
                  .catch(() => Alert.alert(r5('r5.cl.failed')))
              } },
            ])
          }} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 12 }, pressed && { opacity: 0.6 }]}>
            <Ionicons name="trash-outline" size={20} color={t.colors.danger} />
            <Txt weight="700" color={t.colors.danger}>{r5('r5.cl.delete')}</Txt>
          </Pressable>
        )}
      </ScrollView>
    </Screen>
  )
}

function Action({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [{ alignItems: 'center', gap: 6, width: 96 }, pressed && { opacity: 0.6 }]}>
      <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: t.colors.accentSoft, borderWidth: 1, borderColor: `rgba(${BRAND.accentRgb},0.35)`, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={22} color={BRAND.purple} />
      </View>
      <Txt size="xs" weight="600" style={{ textAlign: 'center' }}>{label}</Txt>
    </Pressable>
  )
}
