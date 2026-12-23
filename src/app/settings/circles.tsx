import { useCallback, useState } from 'react'
import { useRouter, useFocusEffect } from 'expo-router'
import { useSpT } from '../../core/i18n/extra/space1223'
import { useSpacePrefs } from '../../features/spaces/spacePrefs'
import { SpaceScreen, SpaceSection, SpaceCard, ValueRow, DisplayChips } from '../../features/spaces/SpaceParts'
import { CIRCLE_SORT, CIRCLE_VIEW, DL_LABEL } from '../../features/spaces/labels'
import { spaceUsage } from '../../features/spaces/spaceStorage'
import { fmtBytes } from '../../features/chat/storageUsage'

/**
 * 23 Dec (owner mockup "Circle Settings"): Experience (default view, sort), Notifications, Media & Storage
 * (auto-download, storage usage) and Appearance (list / card). Replaces the 22 Dec page; circle invitations stay on
 * the Circles screen and archived circles under the Circle tab's ⋮ menu.
 */
export default function CircleSettings() {
  const sp = useSpT()
  const router = useRouter()
  const prefs = useSpacePrefs((s) => s.circles)
  const set = useSpacePrefs((s) => s.set)
  const [used, setUsed] = useState<string | null>(null)
  useFocusEffect(useCallback(() => {
    const u = spaceUsage('circles')
    setUsed(u.total > 0 ? sp('sp.st.ofTotal', { used: fmtBytes(u.total), total: fmtBytes(u.storeBytes) }) : null)
  }, [sp]))
  const go = (pathname: string, params: Record<string, string>) => router.push({ pathname, params } as never)
  return (
    <SpaceScreen title={sp('sp.ci.title')} sub={sp('sp.ci.sub')} icon="people">
      <SpaceSection icon="options-outline" text={sp('sp.sec.experience')} />
      <SpaceCard>
        <ValueRow icon="grid-outline" title={sp('sp.ci.view')} sub={sp('sp.ci.viewSub')} value={sp(CIRCLE_VIEW[prefs.view])} onPress={() => go('/settings/space-choice', { space: 'circles', field: 'view' })} />
        <ValueRow icon="swap-vertical" title={sp('sp.ci.sort')} sub={sp('sp.ci.sortSub')} value={sp(CIRCLE_SORT[prefs.sort])} onPress={() => go('/settings/space-choice', { space: 'circles', field: 'sort' })} />
      </SpaceCard>
      <SpaceSection icon="notifications-outline" text={sp('sp.sec.notifications')} />
      <SpaceCard>
        <ValueRow icon="notifications-outline" title={sp('sp.ci.notif')} sub={sp('sp.ci.notifSub')} onPress={() => go('/settings/space-notifications', { space: 'circles' })} />
      </SpaceCard>
      <SpaceSection icon="layers-outline" text={sp('sp.sec.media')} />
      <SpaceCard>
        <ValueRow icon="download-outline" title={sp('sp.dl.title')} sub={sp('sp.ci.dlSub')} value={sp(DL_LABEL[prefs.autoDl])} onPress={() => go('/settings/space-choice', { space: 'circles', field: 'autoDl' })} />
        <ValueRow icon="server-outline" title={sp('sp.st.title')} sub={used ?? sp('sp.ci.storageSub')} onPress={() => go('/settings/space-storage', { space: 'circles' })} />
      </SpaceCard>
      <SpaceSection icon="color-palette-outline" text={sp('sp.sec.appearance')} />
      <SpaceCard>
        <ValueRow icon="albums-outline" title={sp('sp.ci.cardView')} sub={sp('sp.ci.cardViewSub')} onPress={() => go('/settings/space-appearance', { space: 'circles' })}
          right={<DisplayChips value={prefs.display} onChange={(v) => set('circles', { display: v })} />} />
      </SpaceCard>
    </SpaceScreen>
  )
}
