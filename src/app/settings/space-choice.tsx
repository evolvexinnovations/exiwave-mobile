import { useState } from 'react'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Txt } from '../../ui/components'
import { useSpT, type SpKey } from '../../core/i18n/extra/space1223'
import { useSpacePrefs } from '../../features/spaces/spacePrefs'
import { SpaceScreen, OptionCard, SaveBar, type Option } from '../../features/spaces/SpaceParts'
import type { AutoDl, Space } from '../../features/spaces/spaceModel'

/**
 * 23 Dec (owner mockups): one choice with a Save button — Default View, Sort … By and Media Auto-Download for
 * Circles, Groups and Channels. Kept on this phone.
 */
type Field = 'view' | 'sort' | 'autoDl'

const DL: Option<AutoDl>[] = [
  { key: 'wifi', icon: 'wifi', title: 'sp.dl.wifi', sub: 'sp.dl.wifiSub' },
  { key: 'wifiMobile', icon: 'cellular', title: 'sp.dl.wifiMobile', sub: 'sp.dl.wifiMobileSub' },
  { key: 'never', icon: 'download-outline', title: 'sp.dl.never', sub: 'sp.dl.neverSub' }
] as Option<AutoDl>[]

const SPEC: Record<string, { title: SpKey; hint: SpKey; options: Option<string>[] }> = {
  'circles.view': { title: 'sp.ci.view', hint: 'sp.ci.viewHint', options: [
    { key: 'mine', icon: 'people', title: 'sp.ci.view.mine', sub: 'sp.ci.view.mineSub' },
    { key: 'all', icon: 'grid-outline', title: 'sp.ci.view.all', sub: 'sp.ci.view.allSub' }] as Option<string>[] },
  'circles.sort': { title: 'sp.ci.sort', hint: 'sp.ci.sortHint', options: [
    { key: 'recent', icon: 'time-outline', title: 'sp.ci.sort.recent', sub: 'sp.ci.sort.recentSub' },
    { key: 'az', icon: 'text-outline', title: 'sp.ci.sort.az', sub: 'sp.ci.sort.azSub' }] as Option<string>[] },
  'groups.view': { title: 'sp.gr.view', hint: 'sp.gr.viewHint', options: [
    { key: 'all', icon: 'people', title: 'sp.gr.view.all', sub: 'sp.gr.view.allSub' },
    { key: 'unread', icon: 'chatbubbles-outline', title: 'sp.gr.view.unread', sub: 'sp.gr.view.unreadSub' },
    { key: 'favorites', icon: 'star-outline', title: 'sp.gr.view.favorites', sub: 'sp.gr.view.favoritesSub' }] as Option<string>[] },
  'groups.sort': { title: 'sp.gr.sort', hint: 'sp.gr.sortHint', options: [
    { key: 'recent', icon: 'chatbubbles-outline', title: 'sp.gr.sort.recent', sub: 'sp.gr.sort.recentSub' },
    { key: 'newest', icon: 'time-outline', title: 'sp.gr.sort.newest', sub: 'sp.gr.sort.newestSub' },
    { key: 'az', icon: 'text-outline', title: 'sp.gr.sort.az', sub: 'sp.gr.sort.azSub' }] as Option<string>[] },
  'circles.autoDl': { title: 'sp.dl.title', hint: 'sp.dl.hint.circles', options: DL },
  'groups.autoDl': { title: 'sp.dl.title', hint: 'sp.dl.hint.groups', options: DL },
  'channels.autoDl': { title: 'sp.ch.dl', hint: 'sp.dl.hint.channels', options: DL }
}

export default function SpaceChoice() {
  const sp = useSpT()
  const router = useRouter()
  const { space: rawSpace, field: rawField } = useLocalSearchParams<{ space?: string; field?: string }>()
  const space = (['groups', 'circles', 'channels'].includes(rawSpace ?? '') ? rawSpace : 'circles') as Space
  const field = (['view', 'sort', 'autoDl'].includes(rawField ?? '') ? rawField : 'view') as Field
  const spec = SPEC[`${space}.${field}`] ?? SPEC['circles.view']!
  const current = useSpacePrefs((s) => (s[space] as Record<string, unknown>)[field] as string)
  const set = useSpacePrefs((s) => s.set)
  const [value, setValue] = useState(current)
  const options = spec.options.map((o) => ({ ...o, title: sp(o.title as SpKey), sub: o.sub ? sp(o.sub as SpKey) : undefined }))
  return (
    <SpaceScreen title={sp(spec.title)} sub={sp(spec.hint)} footer={<SaveBar onPress={() => { set(space, { [field]: value } as never); router.back() }} />}>
      <OptionCard options={options} value={value} onChange={setValue} />
      {field === 'autoDl' && <Txt size="sm" muted style={{ marginHorizontal: 4 }}>{sp('sp.dl.note')}</Txt>}
    </SpaceScreen>
  )
}
