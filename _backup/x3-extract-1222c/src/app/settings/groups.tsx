import { ScrollView } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Screen, Header } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { NavRow, SectionTitle } from '../../features/notifications/NotifParts'
import { RowCard } from '../../features/settings/TabSettingsParts'
import { useMe } from '../../hooks/useMe'
import { groupsApi } from '../../modules/groups'
import { useParT } from '../../core/i18n/extra/parity'
import { useU1222T } from '../../core/i18n/extra/ui1222'

/**
 * 22 Dec (owner, decision 1 = B): Groups tab ⋮ → Group settings. Who can add me to groups, pending group
 * invites, and group notifications. (Archived groups are under ⋮ → Archived groups.)
 */
export default function GroupSettings() {
  const t = useTheme()
  const u = useU1222T()
  const par = useParT()
  const router = useRouter()
  const me = useMe()
  const invites = useQuery({ queryKey: ['groupInvites'], queryFn: async () => (await groupsApi.myInvites(0, 50)).items, staleTime: 60_000 })
  const n = invites.data?.length ?? 0
  return (
    <Screen>
      <Header title={u('u22.menu.groupSettings')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md, paddingBottom: 40 }}>
        <SectionTitle text={u('u22.ss.privacy')} />
        <RowCard>
          <NavRow icon="people-circle-outline" title={u('u22.gs.whoCanAdd')} sub={par(`par.vis.${me.data?.groupAddVisibility ?? 'EVERYONE'}` as const)}
            onPress={() => router.push('/privacy/visibility?kind=groups' as never)} />
          <NavRow icon="mail-unread-outline" title={u('u22.gs.invites')} sub={n > 0 ? u('u22.gs.invitesN', { n }) : u('u22.gs.invitesNone')} onPress={() => router.push('/group-invites')} />
        </RowCard>
        <SectionTitle text={u('u22.ss.notifications')} />
        <RowCard>
          <NavRow icon="notifications-outline" title={u('u22.ss.notifications')} sub={u('u22.gs.notifHint')} onPress={() => router.push({ pathname: '/settings/notification-category', params: { cat: 'groups' } } as never)} />
        </RowCard>
      </ScrollView>
    </Screen>
  )
}
