import { ScrollView, Pressable } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Screen, Header, Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { NavRow, SectionTitle } from '../../features/notifications/NotifParts'
import { RowCard } from '../../features/settings/TabSettingsParts'
import { circlesApi } from '../../modules/circles'
import { useCircleArchive } from '../../features/communities/circleArchive'
import { useU1222T } from '../../core/i18n/extra/ui1222'

/**
 * 22 Dec (owner, decision 1 = B): Circle tab ⋮ → Circle settings. Circle invitations, circles archived on this
 * phone (with Unarchive all), and circle notifications.
 */
export default function CircleSettings() {
  const t = useTheme()
  const u = useU1222T()
  const router = useRouter()
  const invited = useQuery({ queryKey: ['circles', 'invited'], queryFn: async () => (await circlesApi.mine('INVITED', 0, 50)).items, staleTime: 60_000 })
  const archived = useCircleArchive((s) => s.ids)
  const n = invited.data?.length ?? 0
  return (
    <Screen>
      <Header title={u('u22.menu.circleSettings')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md, paddingBottom: 40 }}>
        <SectionTitle text={u('u22.cs.yourCircles')} />
        <RowCard>
          <NavRow icon="mail-unread-outline" title={u('u22.cs.invites')} sub={n > 0 ? u('u22.gs.invitesN', { n }) : u('u22.gs.invitesNone')} onPress={() => router.push('/circles' as never)} />
          <NavRow icon="archive-outline" title={u('u22.menu.circleArchive')} sub={u('u22.cs.archivedN', { n: archived.length })} onPress={() => { useCircleArchive.getState().requestOpen(true); router.back() }} />
        </RowCard>
        {archived.length > 0 && (
          <Pressable onPress={() => useCircleArchive.setState({ ids: [] })} accessibilityRole="button" style={{ alignSelf: 'flex-start', paddingVertical: 6, paddingHorizontal: 4 }}>
            <Txt weight="700" color={t.colors.primary}>{u('u22.cs.unarchiveAll')}</Txt>
          </Pressable>
        )}
        <SectionTitle text={u('u22.ss.notifications')} />
        <RowCard>
          <NavRow icon="notifications-outline" title={u('u22.ss.notifications')} sub={u('u22.cs.notifHint')} onPress={() => router.push({ pathname: '/settings/notification-category', params: { cat: 'circles' } } as never)} />
        </RowCard>
      </ScrollView>
    </Screen>
  )
}
