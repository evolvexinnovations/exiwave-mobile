import { useRouter } from 'expo-router'
import { useSpT } from '../../core/i18n/extra/space1223'
import { useSpacePrefs } from '../../features/spaces/spacePrefs'
import { SpaceScreen, SpaceCard, ValueRow, Illustration } from '../../features/spaces/SpaceParts'
import { GROUP_SORT, GROUP_VIEW } from '../../features/spaces/labels'

/** 23 Dec (owner mockup): Group Settings → Group Experience (default view, sort). */
export default function GroupExperience() {
  const sp = useSpT()
  const router = useRouter()
  const prefs = useSpacePrefs((s) => s.groups)
  const go = (field: string) => router.push({ pathname: '/settings/space-choice', params: { space: 'groups', field } } as never)
  return (
    <SpaceScreen title={sp('sp.gr.exp')} sub={sp('sp.gr.expHint')}>
      <SpaceCard><ValueRow icon="grid-outline" title={sp('sp.gr.view')} sub={sp('sp.gr.viewSub')} value={sp(GROUP_VIEW[prefs.view])} onPress={() => go('view')} /></SpaceCard>
      <SpaceCard><ValueRow icon="swap-vertical" title={sp('sp.gr.sort')} sub={sp('sp.gr.sortSub')} value={sp(GROUP_SORT[prefs.sort])} onPress={() => go('sort')} /></SpaceCard>
      <Illustration icon="people" />
    </SpaceScreen>
  )
}
