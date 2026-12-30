import { useState } from 'react'
import { View, Pressable } from 'react-native'
import { useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../ui/components'
import { useTheme, BRAND } from '../../ui/theme'
import { useSpT } from '../../core/i18n/extra/space1223'
import { useSpacePrefs } from '../../features/spaces/spacePrefs'
import { SpaceScreen, SaveBar } from '../../features/spaces/SpaceParts'
import { CHANNEL_CATS, type ChannelCat } from '../../features/spaces/spaceModel'
import { CAT_ICON } from '../../features/spaces/catIcons'


/** 23 Dec (owner mockup): Channels Settings → Content Preferences — categories shown in Find Channels (this phone). */
export default function ChannelContent() {
  const t = useTheme()
  const sp = useSpT()
  const router = useRouter()
  const saved = useSpacePrefs((s) => s.channels.categories)
  const set = useSpacePrefs((s) => s.set)
  const [picked, setPicked] = useState<ChannelCat[]>(saved)
  const toggle = (c: ChannelCat) => setPicked((p) => (p.includes(c) ? p.filter((x) => x !== c) : [...p, c]))
  return (
    <SpaceScreen title={sp('sp.ch.content')} sub={sp('sp.ch.contentHint')} footer={<SaveBar onPress={() => { set('channels', { categories: picked }); router.back() }} disabled={picked.length === 0} />}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {CHANNEL_CATS.map((c) => {
          const on = picked.includes(c)
          return (
            <Pressable key={c} onPress={() => toggle(c)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={sp(`sp.cat.${c}`)}
              style={({ pressed }) => [{ width: '30.5%', aspectRatio: 1.05, borderRadius: 14, borderWidth: on ? 2 : 1, borderColor: on ? '#A78BFA' : t.colors.glassBorder, backgroundColor: t.colors.glassCard, alignItems: 'center', justifyContent: 'center', gap: 8 }, pressed && { opacity: 0.8 }]}>
              <Ionicons name={CAT_ICON[c].icon} size={30} color={CAT_ICON[c].tint} />
              <Txt weight="700">{sp(`sp.cat.${c}`)}</Txt>
              {on && <View style={{ position: 'absolute', top: 6, right: 6, width: 22, height: 22, borderRadius: 6, backgroundColor: BRAND.violet, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="checkmark" size={16} color="#fff" /></View>}
            </Pressable>
          )
        })}
      </View>
    </SpaceScreen>
  )
}
