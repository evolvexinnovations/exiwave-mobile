import { ScrollView, View, Pressable, Alert } from 'react-native'
import { useRouter } from 'expo-router'
import { Screen, Header, Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { NavRow, SwitchRow, SectionTitle } from '../../features/notifications/NotifParts'
import { RowCard } from '../../features/settings/TabSettingsParts'
import { useStatusPrivacy } from '../../features/status/statusPrivacy'
import { useStatusArchive } from '../../features/status/statusArchive'
import { useChatExtras } from '../../features/chat/chatExtras'
import { useDisplayName } from '../../features/chat/names'
import { statusApi } from '../../modules/status'
import { statusAudienceSummary } from '../../features/settings/tabSettingsModel'
import { useU1222T } from '../../core/i18n/extra/ui1222'
import { errorMessage } from '../../shared/errors'

/**
 * 22 Dec (owner, decision 1 = B): Status tab ⋮ → Status settings. Who sees my status and sharing, muted
 * updates (with Unmute), the archive kept on this phone, and status notifications — all in one place.
 */
export default function StatusSettings() {
  const t = useTheme()
  const u = useU1222T()
  const router = useRouter()
  const { mode, except, only, allowShare, setAllowShare } = useStatusPrivacy()
  const archiveOn = useStatusArchive((s) => s.enabled)
  const setArchiveOn = useStatusArchive((s) => s.setEnabled)
  const archived = useStatusArchive((s) => s.items.length)
  const muted = useChatExtras((s) => s.mutedStatus)
  const who = statusAudienceSummary(mode, except, only)
  const whoText = who.key === 'contacts' ? u('u22.ss.whoContacts') : u(who.key === 'except' ? 'u22.ss.whoExcept' : 'u22.ss.whoOnly', { n: who.count })
  // Same as Status privacy: sharing also applies to statuses that are live now (server-side); the switch goes back if that fails.
  const toggleShare = (v: boolean) => {
    setAllowShare(v)
    statusApi.setAllowShare(v).catch((e) => { setAllowShare(!v); Alert.alert(u('u22.ss.allowShare'), errorMessage(e)) })
  }
  return (
    <Screen>
      <Header title={u('u22.menu.statusSettings')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md, paddingBottom: 40 }}>
        <SectionTitle text={u('u22.ss.privacy')} />
        <RowCard>
          <NavRow icon="eye-outline" title={u('u22.ss.who')} sub={whoText} onPress={() => router.push('/status/privacy')} />
          <SwitchRow icon="share-social-outline" title={u('u22.ss.allowShare')} sub={u('u22.ss.allowShareHint')} value={allowShare !== false} onChange={toggleShare} />
        </RowCard>

        <SectionTitle text={u('u22.ss.muted')} />
        <RowCard>
          {muted.length === 0
            ? <Txt muted style={{ padding: 16 }}>{u('u22.ss.mutedNone')}</Txt>
            : muted.map((id) => <MutedRow key={id} id={id} />)}
        </RowCard>

        <SectionTitle text={u('u22.ss.archive')} />
        <RowCard>
          <SwitchRow icon="archive-outline" title={u('u22.ss.keepArchive')} sub={u('u22.ss.keepArchiveHint')} value={archiveOn} onChange={setArchiveOn} />
          <NavRow icon="albums-outline" title={u('u22.menu.statusArchive')} sub={u('u22.ss.archivedCount', { n: archived })} onPress={() => router.push('/status/archive')} />
        </RowCard>

        <SectionTitle text={u('u22.ss.notifications')} />
        <RowCard>
          <NavRow icon="notifications-outline" title={u('u22.ss.notifications')} sub={u('u22.ss.notifHint')} onPress={() => router.push({ pathname: '/settings/notification-category', params: { cat: 'status' } } as never)} />
        </RowCard>
      </ScrollView>
    </Screen>
  )
}

function MutedRow({ id }: { id: string }) {
  const t = useTheme()
  const u = useU1222T()
  const name = useDisplayName(id)
  const unmute = useChatExtras((s) => s.toggleMuteStatus)
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 }}>
      <Txt weight="600" numberOfLines={1} style={{ flex: 1 }}>{name}</Txt>
      <Pressable onPress={() => unmute(id)} accessibilityRole="button" accessibilityLabel={`${u('u22.ss.unmute')} ${name}`} hitSlop={8}
        style={({ pressed }) => [{ paddingHorizontal: 14, height: 34, borderRadius: 17, borderWidth: 1, borderColor: t.colors.primary, justifyContent: 'center' }, pressed && { opacity: 0.7 }]}>
        <Txt size="sm" weight="700" color={t.colors.primary}>{u('u22.ss.unmute')}</Txt>
      </Pressable>
    </View>
  )
}
