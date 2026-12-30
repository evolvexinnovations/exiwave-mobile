import { View, Pressable } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useCvT, type CvKey } from '../../core/i18n/extra/communityx'
import { useQGroupT } from '../../core/i18n/extra/qa1109Group'
import type { Sector } from '../../modules/types'
import { SECTORS, SECTOR_COLOR, SECTOR_ICON } from '../communities/sectors'

/**
 * Community creation: the sector is OPTIONAL. "General" (no sector) is pre-selected; the four sectors stay
 * available for communities that want them. The server accepts a missing sector (CreateCircle.sector is
 * nullable, "classification only") and a new community is always UNVERIFIED — verification is a separate,
 * optional request made later from the community page.
 */
export function OptionalSectorPicker({ value, onChange }: { value: Sector | null; onChange: (s: Sector | null) => void }) {
  const t = useTheme()
  const cv = useCvT()
  const q = useQGroupT()
  const card = (key: string, on: boolean, color: string, icon: keyof typeof Ionicons.glyphMap, title: string, desc: string, onPress: () => void) => (
    <Pressable key={key} onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected: on, checked: on }}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14, borderWidth: on ? 2 : 1,
        borderColor: on ? color : t.colors.border, backgroundColor: on ? (t.dark ? `${color}2E` : `${color}14`) : t.colors.surface }, pressed && { opacity: 0.85 }]}>
      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={20} color="#fff" />
      </View>
      <View style={{ flex: 1 }}>
        <Txt weight="700">{title}</Txt>
        <Txt size="sm" muted numberOfLines={2}>{desc}</Txt>
      </View>
      <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={22} color={on ? color : t.colors.textFaint} />
    </Pressable>
  )
  return (
    <View style={{ gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel={q('qgroup.create.sector')}>
      <Txt size="sm" muted weight="600">{q('qgroup.create.sector')}</Txt>
      {card('GENERAL', value === null, t.colors.primary, 'people', q('qgroup.create.general'), q('qgroup.create.generalDesc'), () => onChange(null))}
      {SECTORS.map((s) => card(s, value === s, SECTOR_COLOR[s], SECTOR_ICON[s], cv(`cv.sector.${s}` as CvKey), cv(`cv.sectorDesc.${s}` as CvKey), () => onChange(s)))}
      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-start' }}>
        <Ionicons name="information-circle-outline" size={16} color={t.colors.textMuted} style={{ marginTop: 1 }} />
        <Txt size="xs" muted style={{ flex: 1 }}>{q('qgroup.create.verifyLater')}</Txt>
      </View>
    </View>
  )
}
