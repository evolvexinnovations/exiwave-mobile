import { View, Pressable } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useCvT, type CvKey } from '../../core/i18n/extra/communityx'
import type { Sector } from '../../modules/types'
import { SECTORS, SECTOR_COLOR, SECTOR_ICON } from './sectors'

/** Four selectable sector cards (exactly one primary sector), with the "this doesn't verify you" note. */
export function SectorPicker({ value, onChange }: { value: Sector | null; onChange: (s: Sector) => void }) {
  const t = useTheme()
  const cv = useCvT()
  return (
    <View style={{ gap: 8 }} accessibilityRole="radiogroup" accessibilityLabel={cv('cv.sector')}>
      <Txt size="sm" muted weight="600">{cv('cv.sector')}</Txt>
      {SECTORS.map((s) => {
        const on = value === s
        const color = SECTOR_COLOR[s]
        return (
          <Pressable key={s} onPress={() => onChange(s)} accessibilityRole="radio" accessibilityState={{ selected: on }}
            style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 14, borderWidth: on ? 2 : 1,
              borderColor: on ? color : t.colors.border, backgroundColor: on ? (t.dark ? `${color}2E` : `${color}14`) : t.colors.surface }, pressed && { opacity: 0.85 }]}>
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={SECTOR_ICON[s]} size={20} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Txt weight="700">{cv(`cv.sector.${s}` as CvKey)}</Txt>
              <Txt size="sm" muted numberOfLines={2}>{cv(`cv.sectorDesc.${s}` as CvKey)}</Txt>
            </View>
            <Ionicons name={on ? 'radio-button-on' : 'radio-button-off'} size={22} color={on ? color : t.colors.textFaint} />
          </Pressable>
        )
      })}
      <View style={{ flexDirection: 'row', gap: 6, alignItems: 'flex-start' }}>
        <Ionicons name="information-circle-outline" size={16} color={t.colors.textMuted} style={{ marginTop: 1 }} />
        <Txt size="xs" muted style={{ flex: 1 }}>{cv('cv.sectorHint')}</Txt>
      </View>
    </View>
  )
}
