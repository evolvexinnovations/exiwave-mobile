import { useRouter } from 'expo-router'
import { useSpT } from '../../core/i18n/extra/space1223'
import { useSpacePrefs } from '../../features/spaces/spacePrefs'
import { SpaceScreen, SpaceCard, ValueRow } from '../../features/spaces/SpaceParts'
import { DL_LABEL } from '../../features/spaces/labels'

/**
 * 23 Dec (owner mockup "Channels Settings"): Channel Experience, Notifications, Auto-Download, Privacy and Content
 * Preferences. Opened from the Channels tab's ⋮ menu.
 */
export default function ChannelsSettings() {
  const sp = useSpT()
  const router = useRouter()
  const autoDl = useSpacePrefs((s) => s.channels.autoDl)
  const go = (pathname: string, params?: Record<string, string>) => router.push((params ? { pathname, params } : pathname) as never)
  return (
    <SpaceScreen title={sp('sp.ch.title')}>
      <SpaceCard><ValueRow icon="albums-outline" title={sp('sp.ch.exp')} sub={sp('sp.ch.expSub')} onPress={() => go('/settings/channel-experience')} /></SpaceCard>
      <SpaceCard><ValueRow icon="notifications-outline" title={sp('sp.gr.notif')} sub={sp('sp.ch.notifSub')} onPress={() => go('/settings/space-notifications', { space: 'channels' })} /></SpaceCard>
      <SpaceCard><ValueRow icon="download-outline" title={sp('sp.ch.dl')} sub={sp('sp.ch.dlSub')} value={sp(DL_LABEL[autoDl])} onPress={() => go('/settings/space-choice', { space: 'channels', field: 'autoDl' })} /></SpaceCard>
      <SpaceCard><ValueRow icon="lock-closed-outline" title={sp('sp.ch.priv')} sub={sp('sp.ch.privSub')} onPress={() => go('/settings/channel-privacy')} /></SpaceCard>
      <SpaceCard><ValueRow icon="layers-outline" title={sp('sp.ch.content')} sub={sp('sp.ch.contentSub')} onPress={() => go('/settings/channel-content')} /></SpaceCard>
    </SpaceScreen>
  )
}
