import { useState } from 'react'
import { View, Pressable } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useW8T, type W8Key } from '../../core/i18n/extra/wave8'
import type { Sector } from '../../modules/types'
import { SECTOR_COLOR } from './sectors'

/** The rules for the verified tick, written for the people applying (and readable by every member). */
export function VerificationRules({ sector, sectorLabel, initiallyOpen }: { sector: Sector | null; sectorLabel: string; initiallyOpen?: boolean }) {
  const t = useTheme()
  const w = useW8T()
  const [open, setOpen] = useState(!!initiallyOpen)
  const color = sector ? SECTOR_COLOR[sector] : t.colors.primary
  const rules: { icon: keyof typeof Ionicons.glyphMap; key: W8Key; extra?: W8Key }[] = [
    { icon: 'mail-outline', key: 'w8.vr.r1', extra: sector === 'GOVERNMENT' ? 'w8.vr.r1gov' : sector === 'EDUCATION' ? 'w8.vr.r1edu' : undefined },
    { icon: 'document-attach-outline', key: 'w8.vr.r2' },
    { icon: 'shield-checkmark-outline', key: 'w8.vr.r3' },
    { icon: 'time-outline', key: 'w8.vr.r4' }
  ]
  return (
    <View style={{ borderRadius: 14, borderWidth: 1, borderColor: t.colors.border, overflow: 'hidden' }}>
      <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, backgroundColor: t.colors.surfaceAlt }}>
        <Ionicons name="ribbon-outline" size={20} color={color} />
        <Txt weight="700" style={{ flex: 1 }}>{w('w8.vr.title')}</Txt>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={t.colors.textFaint} />
      </Pressable>
      {open && (
        <View style={{ padding: 12, gap: 12 }}>
          {rules.map((r, i) => (
            <Row key={r.key} style={{ gap: 10, alignItems: 'flex-start' }}>
              <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
                <Txt size="xs" weight="800" color="#fff">{i + 1}</Txt>
              </View>
              <View style={{ flex: 1, gap: 3 }}>
                <Txt size="sm">{w(r.key).replace('{sector}', sectorLabel)}</Txt>
                {!!r.extra && <Txt size="sm" weight="700" color={color}>{w(r.extra)}</Txt>}
              </View>
              <Ionicons name={r.icon} size={18} color={t.colors.textFaint} />
            </Row>
          ))}
        </View>
      )}
    </View>
  )
}
