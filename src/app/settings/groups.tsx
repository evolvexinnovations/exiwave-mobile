import { useRouter } from 'expo-router'
import { useSpT } from '../../core/i18n/extra/space1223'
import { SpaceScreen, SpaceCard, ValueRow } from '../../features/spaces/SpaceParts'

/**
 * 23 Dec (owner mockup "Group Settings"): Group Experience, Privacy & Invitations, Notifications, Media & Storage,
 * Appearance. (22 Dec page had who-can-add, invites and notifications; they're inside these now.)
 */
export default function GroupSettings() {
  const sp = useSpT()
  const router = useRouter()
  const go = (pathname: string, params?: Record<string, string>) => router.push((params ? { pathname, params } : pathname) as never)
  return (
    <SpaceScreen title={sp('sp.gr.title')} sub={sp('sp.gr.sub')}>
      <SpaceCard><ValueRow icon="options-outline" title={sp('sp.gr.exp')} sub={sp('sp.gr.expSub')} onPress={() => go('/settings/group-experience')} /></SpaceCard>
      <SpaceCard><ValueRow icon="shield-checkmark-outline" title={sp('sp.gr.priv')} sub={sp('sp.gr.privSub')} onPress={() => go('/settings/group-privacy')} /></SpaceCard>
      <SpaceCard><ValueRow icon="notifications-outline" title={sp('sp.gr.notif')} sub={sp('sp.gr.notifSub')} onPress={() => go('/settings/space-notifications', { space: 'groups' })} /></SpaceCard>
      <SpaceCard><ValueRow icon="layers-outline" title={sp('sp.gr.media')} sub={sp('sp.gr.mediaSub')} onPress={() => go('/settings/group-media')} /></SpaceCard>
      <SpaceCard><ValueRow icon="color-palette-outline" title={sp('sp.gr.app')} sub={sp('sp.gr.appSub')} onPress={() => go('/settings/space-appearance', { space: 'groups' })} /></SpaceCard>
    </SpaceScreen>
  )
}
