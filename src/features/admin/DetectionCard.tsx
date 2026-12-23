import { Pressable, View } from 'react-native'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import type { Row } from '../../modules/sipAdmin'
import { RiskPill, when } from './AdminUi'

/** One detection with its explanation (rule codes + plain sentence), as the brief asks for every finding. */
export function DetectionCard({ d, onIncident }: { d: Row; onIncident?: (id: string) => void }) {
  const t = useTheme()
  return (
    <View style={{ borderRadius: 14, padding: 12, gap: 4, backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <RiskPill risk={d.risk} />
        <Txt weight="700" style={{ flex: 1 }}>{String(d.kind ?? '').replace(/_/g, ' ').toLowerCase()}</Txt>
        <Txt size="xs" muted>{when(d.createdAt)}</Txt>
      </View>
      {!!d.explanation && <Txt size="sm">{String(d.explanation)}</Txt>}
      <Txt size="xs" muted>
        {[d.ruleCodes ? `rules: ${String(d.ruleCodes).replace(/\|/g, ', ')}` : '', d.mode ? `mode: ${String(d.mode)}` : '', d.country ? String(d.country) : '', d.trustId ? String(d.trustId) : ''].filter(Boolean).join(' · ')}
      </Txt>
      {!!d.incidentId && onIncident && (
        <Pressable onPress={() => onIncident(String(d.incidentId))} accessibilityRole="link"><Txt size="sm" weight="700" color={t.colors.primary}>Open incident →</Txt></Pressable>
      )}
    </View>
  )
}
