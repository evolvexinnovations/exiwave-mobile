import { useState } from 'react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Txt } from '../../ui/components'
import { useSpT } from '../../core/i18n/extra/space1223'
import { useSpacePrefs } from '../../features/spaces/spacePrefs'
import { SpaceScreen, SaveBar, DisplayPicker, SpaceCard, ToggleRow } from '../../features/spaces/SpaceParts'
import type { Display } from '../../features/spaces/spaceModel'

/** 23 Dec (owner mockups): Circle Card View / Groups → Appearance (list or cards; groups: show member count). */
export default function SpaceAppearance() {
  const sp = useSpT()
  const router = useRouter()
  const { space: raw } = useLocalSearchParams<{ space?: string }>()
  const space = raw === 'groups' ? 'groups' : 'circles'
  const prefs = useSpacePrefs((s) => s[space])
  const set = useSpacePrefs((s) => s.set)
  const [display, setDisplay] = useState<Display>(prefs.display)
  const [members, setMembers] = useState(space === 'groups' ? useSpacePrefs.getState().groups.showMembers : true)
  function save() {
    if (space === 'groups') set('groups', { display, showMembers: members })
    else set('circles', { display })
    router.back()
  }
  return (
    <SpaceScreen title={sp(space === 'groups' ? 'sp.gr.app' : 'sp.ci.cardView')} sub={sp(space === 'groups' ? 'sp.gr.appHint' : 'sp.ci.cardViewHint')} footer={<SaveBar onPress={save} />}>
      {space === 'groups' && <Txt weight="700" style={{ marginLeft: 2 }}>{sp('sp.gr.groupView')}</Txt>}
      <DisplayPicker value={display} onChange={setDisplay} />
      {space === 'groups' && (
        <SpaceCard>
          <ToggleRow icon="people-outline" title={sp('sp.gr.members')} sub={sp('sp.gr.membersSub')} value={members} onChange={setMembers} />
        </SpaceCard>
      )}
    </SpaceScreen>
  )
}
