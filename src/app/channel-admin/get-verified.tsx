import { View, ScrollView, Pressable } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useQuery } from '@tanstack/react-query'
import { Screen, Header, Txt, Loader, Empty, Button } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { channelsApi } from '../../modules/round5'
import { VerifiedBadge } from '../../features/verified/VerifiedBadge'
import { requirements, planAction, useCpT, type CpKey } from '../../features/channels/channelPlan'
import { errorMessage } from '../../shared/errors'
import { longDate } from '../../shared/time'

const PURPLE = '#A855F7'

/** 23 Dec (owner mockup screen 5): Channel Verification → Get Verified (benefits, eligibility, Choose a Plan & Apply). */
export default function GetVerifiedScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const t = useTheme()
  const cp = useCpT()
  const router = useRouter()
  const back = () => (router.canGoBack() ? router.back() : router.replace(`/channel-info?id=${id}` as never))
  const q = useQuery({ queryKey: ['channel', id, 'plan'], queryFn: () => channelsApi.verificationPlan(id!), enabled: !!id })

  if (q.isLoading) return <Screen><Header title={cp('cp.title')} onBack={back} /><Loader /></Screen>
  if (q.isError || !q.data) return (
    <Screen><Header title={cp('cp.title')} onBack={back} />
      <Empty icon="cloud-offline-outline" title={cp('cp.title')} message={errorMessage(q.error)} actionTitle="Retry" onAction={() => void q.refetch()} />
    </Screen>
  )
  const o = q.data
  const action = planAction(o)
  const card = { borderRadius: 16, borderWidth: 1, borderColor: PURPLE, backgroundColor: t.colors.glassCard, padding: 14, gap: 8 } as const
  const dot = (ok: boolean) => (
    <View style={{ width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: ok ? PURPLE : '#F59E0B' }}>
      {ok ? <Ionicons name="checkmark" size={12} color="#fff" /> : <Txt size="xs" weight="800" color="#fff">!</Txt>}
    </View>
  )
  const reqText = (k: 'profile' | 'followers' | 'violations') => (k === 'profile' ? cp('cp.profile') : k === 'followers' ? cp('cp.followers', { min: o.eligibility.minFollowers.toLocaleString('en-IN') }) : cp('cp.violations'))
  return (
    <Screen>
      <Header title={cp('cp.title')} onBack={back} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: 14, paddingBottom: 40 }}>
        <View style={{ alignItems: 'center', gap: 6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
            <Txt color="#C084FC">✦</Txt><VerifiedBadge size={64} /><Txt color="#C084FC">✦</Txt>
          </View>
          <Txt size="xl" weight="800">{o.verified ? cp('cp.verified') : cp('cp.get')}</Txt>
          <Txt size="sm" muted style={{ textAlign: 'center' }}>
            {o.verified && o.verifiedUntil ? cp('cp.until', { date: longDate(o.verifiedUntil) }) : cp('cp.intro')}
          </Txt>
        </View>

        <View style={card}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Ionicons name="ribbon" size={20} color="#FACC15" /><Txt weight="700">{cp('cp.benefits')}</Txt></View>
          {(['cp.b1', 'cp.b2', 'cp.b3', 'cp.b4'] as CpKey[]).map((k, i) => (
            <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>{dot(true)}<Txt size="sm">{cp(k)}</Txt>{i === 0 && <VerifiedBadge size={14} />}</View>
          ))}
        </View>

        {!o.verified && (
          <View style={card}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><Ionicons name="document-text-outline" size={20} color={t.colors.text} /><Txt weight="700">{cp('cp.elig')}</Txt></View>
            {requirements(o.eligibility).map((r) => (
              <View key={r.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                {dot(r.ok)}
                <View style={{ flex: 1 }}>
                  <Txt size="sm">{reqText(r.key)}</Txt>
                  {r.key === 'profile' && <Txt size="xs" muted>{r.missing.length ? cp('cp.add', { list: r.missing.join(', ') }) : cp('cp.profileHint')}</Txt>}
                  {r.key === 'followers' && <Txt size="xs" muted>{cp('cp.have', { n: o.eligibility.followers.toLocaleString('en-IN') })}</Txt>}
                </View>
              </View>
            ))}
          </View>
        )}

        {o.latest?.status === 'REJECTED' && !!o.latest.reviewNote && !o.verified && <Txt size="sm" color={t.colors.danger}>{cp('cp.rejected', { note: o.latest.reviewNote })}</Txt>}

        {action === 'choose' || action === 'renew' || action === 'notEligible'
          ? <Button title={cp(action === 'renew' ? 'cp.renew' : 'cp.choose')} variant="gradient" disabled={action === 'notEligible'}
              onPress={() => router.push(`/channel-admin/verification-plan?id=${id}` as never)} />
          : action !== 'none' && <Txt size="sm" muted style={{ textAlign: 'center' }}>{cp(`cp.${action}` as CpKey)}</Txt>}
        {action === 'notEligible' && <Txt size="xs" muted style={{ textAlign: 'center' }}>{cp('cp.notEligible')}</Txt>}

        {o.isOwner && !o.verified && action !== 'pending' && (
          <Pressable onPress={() => router.push(`/channel-admin/verification?id=${id}` as never)} accessibilityRole="link" style={{ alignSelf: 'center', padding: 6 }}>
            <Txt size="sm" color={t.colors.primary}>{cp('cp.free')}</Txt>
          </Pressable>
        )}
      </ScrollView>
    </Screen>
  )
}
