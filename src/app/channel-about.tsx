import { ScrollView, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Screen, Header, Txt, Loader } from '../ui/components'
import { useTheme } from '../ui/theme'
import { channelsApi } from '../modules/round5'
import { useT7 } from '../core/i18n/extra/tester1223'
import { useSpT } from '../core/i18n/extra/space1223'
import { compactCount } from '../features/chat/formatting'
import { shortDate } from '../shared/time'

/** 23 Dec (tester row 26): Channel Info → About — the description and the channel's details. */
export default function ChannelAbout() {
  const t = useTheme()
  const t7 = useT7()
  const sp = useSpT()
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id: string }>()
  const q = useQuery({ queryKey: ['channel', id, 'info'], queryFn: () => channelsApi.info(id!), enabled: !!id })
  const c = q.data?.channel
  const line = (label: string, value: string) => (
    <View style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: t.colors.border }}>
      <Txt size="sm" muted>{label}</Txt>
      <Txt weight="700">{value}</Txt>
    </View>
  )
  return (
    <Screen>
      <Header title={t7('t7.ab.title')} onBack={() => router.back()} />
      {!c ? <Loader /> : (
        <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: 14, paddingBottom: 40 }}>
          <View style={{ borderRadius: 14, borderWidth: 1, borderColor: t.colors.glassBorder, backgroundColor: t.colors.glassCard, padding: 14, gap: 6 }}>
            <Txt weight="800" size="lg">{c.name}</Txt>
            <Txt selectable muted={!c.description?.trim()}>{c.description?.trim() || t7('t7.ci.noDesc')}</Txt>
          </View>
          <View>
            {line(t7('t7.ci.category'), sp(`sp.cat.${c.category ?? 'OTHER'}`))}
            {line(t7('t7.ci.followers'), compactCount(c.followers))}
            {line(t7('t7.ci.createdOn'), shortDate(c.createdAt))}
            {line(t7('t7.ci.createdBy'), q.data?.ownerName || '—')}
            {line(t7('t7.ci.admins'), String(q.data?.admins ?? 0))}
            {line(t7('t7.ci.find'), sp(`sp.ch.find.${c.discoverable ?? 'EVERYONE'}`))}
            {line(t7('t7.ci.follow'), sp(`sp.ch.follow.${c.followPolicy ?? 'EVERYONE'}`))}
            {c.verified && line(t7('t7.ci.verification'), c.verifiedOrgName ? t7('t7.ci.verifiedBy', { org: c.verifiedOrgName }) : t7('t7.ci.isVerified'))}
          </View>
        </ScrollView>
      )}
    </Screen>
  )
}
