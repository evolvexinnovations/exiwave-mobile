import { useState } from 'react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useSpT } from '../../core/i18n/extra/space1223'
import { useSpacePrefs } from '../../features/spaces/spacePrefs'
import { SpaceScreen, OptionCard, SaveBar, type Option } from '../../features/spaces/SpaceParts'
import { TONE_LABEL } from '../../features/spaces/labels'
import { applySpaceSound } from '../../features/spaces/spaceSound'
import { previewTone } from '../../features/notifications/NotifParts'
import type { Space, SpaceTone } from '../../features/spaces/spaceModel'

/** Sound files bundled with the app (assets/sounds), for the preview when a tone is picked. */
const FILES: Partial<Record<SpaceTone, number>> = {
  personal: require('../../../assets/sounds/personal.wav'),
  group: require('../../../assets/sounds/group.wav'),
  community: require('../../../assets/sounds/community.wav'),
  soft: require('../../../assets/sounds/received.wav')
}
/** "ExiWave Tone" = the sound each space already used: group and circle chats → group, channels → community. */
const DEFAULT_FILE: Record<Space, SpaceTone> = { groups: 'group', circles: 'group', channels: 'community' }

/** 23 Dec (owner mockups): Notification Sound / Alert Tone for Groups, Circles or Channels (this phone). */
export default function SpaceTonePicker() {
  const sp = useSpT()
  const router = useRouter()
  const { space: raw } = useLocalSearchParams<{ space?: string }>()
  const space = (['groups', 'circles', 'channels'].includes(raw ?? '') ? raw : 'circles') as Space
  const current = useSpacePrefs((s) => s[space].tone)
  const set = useSpacePrefs((s) => s.set)
  const [value, setValue] = useState<SpaceTone>(current)
  const options: Option<SpaceTone>[] = (Object.keys(TONE_LABEL) as SpaceTone[]).map((k) => ({
    key: k, icon: k === 'none' ? 'notifications-off-outline' : k === 'default' ? 'musical-notes' : 'musical-note-outline', title: sp(TONE_LABEL[k])
  }))
  function pick(k: SpaceTone) {
    setValue(k)
    const key = k === 'default' ? DEFAULT_FILE[space] : k
    const f = FILES[key]
    // 29 Dec (row 40): on the notification volume, like the real alert (see previewTone).
    if (f) previewTone(key === 'personal' || key === 'group' || key === 'community' ? key : null, f)
  }
  return (
    <SpaceScreen title={sp(space === 'channels' ? 'sp.tone.alert' : 'sp.tone.title')} sub={sp('sp.tone.hint')}
      footer={<SaveBar onPress={() => { set(space, { tone: value }); void applySpaceSound(space); router.back() }} />}>
      <OptionCard options={options} value={value} onChange={pick} />
    </SpaceScreen>
  )
}
