import { View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../ui/components'
import { useTheme, BRAND } from '../../ui/theme'
import { useSpT, type SpKey } from '../../core/i18n/extra/space1223'
import { fmtBytes } from '../chat/storageUsage'
import { percentOf, type MediaType } from './spaceModel'
import type { SpaceUsage } from './spaceStorage'
import { SpaceCard, ValueRow } from './SpaceParts'

const ROWS: { key: MediaType; icon: keyof typeof Ionicons.glyphMap; label: SpKey }[] = [
  { key: 'photos', icon: 'image-outline', label: 'sp.st.photos' },
  { key: 'videos', icon: 'videocam-outline', label: 'sp.st.videos' },
  { key: 'documents', icon: 'document-text-outline', label: 'sp.st.documents' },
  { key: 'other', icon: 'document-outline', label: 'sp.st.other' }
]

/** The used / total bar ("2.4 GB of 5 GB used · 48%"). */
export function UsageBar({ name, u, icon = true }: { name: string; u: SpaceUsage; icon?: boolean }) {
  const t = useTheme()
  const sp = useSpT()
  const pct = percentOf(u.total, u.storeBytes)
  return (
    <SpaceCard>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }}>
        {icon && <View style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.primary + '24' }}><Ionicons name="server-outline" size={24} color="#C4B5FD" /></View>}
        <View style={{ flex: 1, gap: 4 }}>
          <Row><Txt weight="800" style={{ flex: 1 }}>{name}</Txt><Txt weight="700">{pct}%</Txt></Row>
          <Txt size="sm" muted>{sp('sp.st.ofTotal', { used: fmtBytes(u.total), total: fmtBytes(u.storeBytes) })}</Txt>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: t.colors.border, overflow: 'hidden', marginTop: 4 }} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: pct }}>
            <View style={{ width: `${pct}%`, height: 8, borderRadius: 4, backgroundColor: BRAND.violet }} />
          </View>
        </View>
      </View>
    </SpaceCard>
  )
}

/** Photos / Videos / Documents / Other Files with their sizes. */
export function TypeRows({ u, onPress }: { u: SpaceUsage; onPress?: () => void }) {
  const sp = useSpT()
  return (
    <SpaceCard>
      {ROWS.map((r) => <ValueRow key={r.key} icon={r.icon} title={sp(r.label)} value={fmtBytes(u[r.key])} onPress={onPress} />)}
    </SpaceCard>
  )
}
