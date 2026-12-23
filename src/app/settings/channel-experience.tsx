import { useState } from 'react'
import { View, Pressable, Modal } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useSpT } from '../../core/i18n/extra/space1223'
import { useSpacePrefs } from '../../features/spaces/spacePrefs'
import { SpaceScreen, OptionCard, DisplayPicker, SaveBar, Radio } from '../../features/spaces/SpaceParts'
import { CHANNEL_SORT } from '../../features/spaces/labels'
import type { ChannelPrefs } from '../../features/spaces/spaceModel'

/** 23 Dec (owner mockup): Channels Settings → Channel Experience (default view, list / card, sort). */
export default function ChannelExperience() {
  const t = useTheme()
  const sp = useSpT()
  const router = useRouter()
  const prefs = useSpacePrefs((s) => s.channels)
  const set = useSpacePrefs((s) => s.set)
  const [view, setView] = useState(prefs.view)
  const [display, setDisplay] = useState(prefs.display)
  const [sort, setSort] = useState(prefs.sort)
  const [sortOpen, setSortOpen] = useState(false)
  return (
    <SpaceScreen title={sp('sp.ch.exp')} footer={<SaveBar onPress={() => { set('channels', { view, display, sort }); router.back() }} />}>
      <Txt weight="800" size="lg">{sp('sp.ch.view')}</Txt>
      <OptionCard value={view} onChange={setView} options={[
        { key: 'following', icon: 'albums-outline', title: sp('sp.ch.view.following'), sub: sp('sp.ch.view.followingSub') },
        { key: 'find', icon: 'search-outline', title: sp('sp.ch.view.find'), sub: sp('sp.ch.view.findSub') }
      ]} />
      <Txt weight="800" size="lg" style={{ marginTop: 6 }}>{sp('sp.ch.display')}</Txt>
      <DisplayPicker value={display} onChange={setDisplay} gridIcon="radio-outline" />
      <Txt weight="800" size="lg" style={{ marginTop: 6 }}>{sp('sp.ch.sortBy')}</Txt>
      <Pressable onPress={() => setSortOpen(true)} accessibilityRole="button" accessibilityLabel={`${sp('sp.ch.sortBy')}, ${sp(CHANNEL_SORT[sort])}`}
        style={({ pressed }) => [{ height: 48, borderRadius: 12, borderWidth: 1, borderColor: t.colors.glassBorder, backgroundColor: t.colors.glassCard, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center' }, pressed && { opacity: 0.8 }]}>
        <Txt weight="600" style={{ flex: 1 }}>{sp(CHANNEL_SORT[sort])}</Txt>
        <Ionicons name="chevron-down" size={20} color={t.colors.text} />
      </Pressable>
      <Modal visible={sortOpen} transparent animationType="fade" onRequestClose={() => setSortOpen(false)}>
        <Pressable onPress={() => setSortOpen(false)} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'center', padding: 32 }}>
          <View style={{ borderRadius: 16, backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.glassBorder, paddingVertical: 6 }}>
            {(Object.keys(CHANNEL_SORT) as ChannelPrefs['sort'][]).map((k) => (
              <Pressable key={k} onPress={() => { setSort(k); setSortOpen(false) }} accessibilityRole="radio" accessibilityState={{ checked: sort === k }}
                style={({ pressed }) => [{ paddingHorizontal: 16, paddingVertical: 14 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                <Row gap={12}><Txt weight="600" style={{ flex: 1 }}>{sp(CHANNEL_SORT[k])}</Txt><Radio on={sort === k} /></Row>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </SpaceScreen>
  )
}
