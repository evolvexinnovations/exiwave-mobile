import { useCallback, useState } from 'react'
import { Alert, Pressable } from 'react-native'
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useT } from '../../core/i18n'
import { useSpT } from '../../core/i18n/extra/space1223'
import { SpaceScreen } from '../../features/spaces/SpaceParts'
import { UsageBar, TypeRows } from '../../features/spaces/StorageCard'
import { spaceUsage, clearSpaceMedia, type SpaceUsage } from '../../features/spaces/spaceStorage'
import { fmtBytes } from '../../features/chat/storageUsage'

/**
 * 23 Dec (owner mockups): Storage Usage for Circles or Groups — media this phone keeps for those chats, by type, out
 * of all ExiWave media on the phone, and "Clear … Cache" (downloaded media only; messages stay).
 */
export default function SpaceStorage() {
  const t = useTheme()
  const sp = useSpT()
  const tr = useT()
  const router = useRouter()
  const { space: raw } = useLocalSearchParams<{ space?: string }>()
  const space = raw === 'groups' ? 'groups' : 'circles'
  const [u, setU] = useState<SpaceUsage | null>(null)
  const [note, setNote] = useState<string | null>(null)
  useFocusEffect(useCallback(() => { setU(spaceUsage(space)) }, [space]))
  function clear() {
    Alert.alert(sp(space === 'groups' ? 'sp.st.clear.groups' : 'sp.st.clear.circles'), sp('sp.st.clearQ'), [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: sp('sp.st.clearDo'), style: 'destructive', onPress: () => { const r = clearSpaceMedia(space); setNote(sp('sp.st.cleared', { size: fmtBytes(r.bytes) })); setU(spaceUsage(space)) } }
    ])
  }
  return (
    <SpaceScreen title={sp('sp.st.title')} sub={sp(space === 'groups' ? 'sp.st.hint.groups' : 'sp.st.hint.circles')}>
      {u && <UsageBar name={sp(space === 'groups' ? 'sp.st.name.groups' : 'sp.st.name.circles')} u={u} />}
      {u && <TypeRows u={u} onPress={() => router.push('/settings/storage' as never)} />}
      <Pressable onPress={clear} accessibilityRole="button" disabled={!u || u.total === 0}
        style={({ pressed }) => [{ height: 48, borderRadius: 24, borderWidth: 1, borderColor: '#A78BFA', alignItems: 'center', justifyContent: 'center', opacity: !u || u.total === 0 ? 0.5 : pressed ? 0.7 : 1 }]}>
        <Row gap={8}><Ionicons name="brush-outline" size={18} color={t.colors.text} /><Txt weight="700">{sp(space === 'groups' ? 'sp.st.clear.groups' : 'sp.st.clear.circles')}</Txt></Row>
      </Pressable>
      {!!note && <Txt size="sm" color={t.colors.success} style={{ textAlign: 'center' }}>{note}</Txt>}
      <Txt size="sm" muted style={{ marginHorizontal: 4 }}>{sp('sp.st.totalNote')}</Txt>
    </SpaceScreen>
  )
}
