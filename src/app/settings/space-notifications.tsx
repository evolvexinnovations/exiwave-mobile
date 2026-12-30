import { useLocalSearchParams, useRouter } from 'expo-router'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useSpT } from '../../core/i18n/extra/space1223'
import { useSpacePrefs } from '../../features/spaces/spacePrefs'
import { useNotifPrefs } from '../../features/spaces/useNotifPrefs'
import { SpaceScreen, SpaceCard, ToggleRow, ValueRow } from '../../features/spaces/SpaceParts'
import { applySpaceSound } from '../../features/spaces/spaceSound'
import { TONE_LABEL } from '../../features/spaces/labels'
import type { Space } from '../../features/spaces/spaceModel'

/**
 * 23 Dec (owner mockups): Circle Notifications / Group Notifications / Channel Notifications. The switches are the
 * account's (server: they decide what rings when the app is closed); tone and vibration are this phone's.
 */
export default function SpaceNotifications() {
  const t = useTheme()
  const sp = useSpT()
  const router = useRouter()
  const { space: raw } = useLocalSearchParams<{ space?: string }>()
  const space = (['groups', 'circles', 'channels'].includes(raw ?? '') ? raw : 'circles') as Space
  const n = useNotifPrefs()
  const tone = useSpacePrefs((s) => s[space].tone)
  const vibrate = useSpacePrefs((s) => s[space].vibrate)
  const set = useSpacePrefs((s) => s.set)
  const toneRow = (
    <ValueRow icon="musical-notes-outline" title={sp(space === 'channels' ? 'sp.tone.alert' : 'sp.tone.title')} value={sp(TONE_LABEL[tone])}
      onPress={() => router.push({ pathname: '/settings/space-tone', params: { space } } as never)} />
  )
  const foot = n.error ? <Txt size="sm" color={t.colors.danger}>{sp('sp.saveFailed')}</Txt> : <Txt size="sm" muted style={{ marginHorizontal: 4 }}>{sp('sp.tone.hint')}</Txt>
  const vibRow = <ToggleRow icon="phone-portrait-outline" title={sp('sp.vibration')} value={vibrate} onChange={(v) => { set(space, { vibrate: v }); void applySpaceSound(space) }} />

  if (space === 'circles') {
    const on = n.value('circles')
    return (
      <SpaceScreen title={sp('sp.ci.notif')} sub={sp('sp.ci.notifHint')}>
        <SpaceCard>
          <ToggleRow icon="notifications-outline" title={sp('sp.ci.enable')} value={on} onChange={(v) => void n.set('circles', v)} />
          <ToggleRow icon="chatbubble-ellipses-outline" title={sp('sp.ci.messages')} value={n.value('circleMessages')} disabled={!on} onChange={(v) => void n.set('circleMessages', v)} />
          <ToggleRow icon="at" title={sp('sp.ci.mentions')} value={n.value('circleMentions')} disabled={!on} onChange={(v) => void n.set('circleMentions', v)} />
          <ToggleRow icon="megaphone-outline" title={sp('sp.ci.announcements')} value={n.value('circleAnnouncements')} disabled={!on} onChange={(v) => void n.set('circleAnnouncements', v)} />
          <ToggleRow icon="people-outline" title={sp('sp.ci.invites')} value={n.value('circleInvites')} disabled={!on} onChange={(v) => void n.set('circleInvites', v)} />
        </SpaceCard>
        <SpaceCard>{toneRow}{vibRow}</SpaceCard>
        {foot}
      </SpaceScreen>
    )
  }
  if (space === 'groups') {
    return (
      <SpaceScreen title={sp('sp.gr.notif')} sub={sp('sp.gr.notifHint')}>
        <SpaceCard>
          <ToggleRow icon="notifications-outline" title={sp('sp.gr.groupNotif')} sub={sp('sp.gr.groupNotifSub')} value={n.value('groups')} onChange={(v) => void n.set('groups', v)} />
          {toneRow}
          {vibRow}
        </SpaceCard>
        {foot}
      </SpaceScreen>
    )
  }
  return (
    <SpaceScreen title={sp('sp.gr.notif')} sub={sp('sp.ch.notifSub')}>
      <SpaceCard>
        <ToggleRow icon="radio-outline" title={sp('sp.ch.channelNotif')} sub={sp('sp.ch.channelNotifSub')} value={n.value('channels')} onChange={(v) => void n.set('channels', v)} />
        {toneRow}
        {vibRow}
        <ToggleRow icon="eye-outline" title={sp('sp.ch.preview')} sub={sp('sp.ch.previewSub')} value={n.value('channelPreview')} onChange={(v) => void n.set('channelPreview', v)} />
      </SpaceCard>
      {foot}
    </SpaceScreen>
  )
}
