import { useState } from 'react'
import { View, Pressable, ActivityIndicator } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../../ui/components'
import { useTheme, FEATURE, BRAND } from '../../../ui/theme'
import { Presence, Bars } from './motion'

export type PillKind = 'listening' | 'understanding' | 'thinking' | 'speaking' | 'clarify' | 'failed'

/**
 * One slim pill that floats above the input and says what Exi is doing right now, with the single
 * control that matters for that state (Cancel / Stop / Retry / Speak). It is absolutely positioned
 * by the parent and fades in and out, so the conversation never jumps when the state changes.
 */
export interface PillAction { label: string; icon?: keyof typeof Ionicons.glyphMap; onPress: () => void; color?: string }

export function StatusPill({ kind, labels, actions }: { kind: PillKind | null; labels: Record<PillKind, string>; actions: Partial<Record<PillKind, PillAction>> }) {
  const t = useTheme()
  const accent: Record<PillKind, string> = { listening: BRAND.cyan, understanding: BRAND.cyan, thinking: BRAND.violet, speaking: FEATURE.exi, clarify: '#F59E0B', failed: t.colors.danger }
  // Remember the last real state so the pill keeps its words while fading out instead of flashing empty.
  const [shown, setShown] = useState<PillKind>(kind ?? 'thinking')
  if (kind && kind !== shown) setShown(kind)
  const k = kind ?? shown
  const label = labels[k]
  const action = actions[k]
  const c = accent[k]
  return (
    <Presence visible={kind !== null} style={{ alignItems: 'center' }}>
      <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 36, paddingLeft: 14, paddingRight: action ? 6 : 14, borderRadius: 18, backgroundColor: t.colors.card, borderWidth: 0.5, borderColor: t.colors.border, maxWidth: '92%', shadowColor: '#000', shadowOpacity: t.dark ? 0.35 : 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 3 }}>
        {k === 'listening' || k === 'speaking' ? <Bars active color={c} height={14} width={2.5} />
          : k === 'thinking' || k === 'understanding' ? <ActivityIndicator size="small" color={c} />
          : <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c }} />}
        <Txt size="sm" weight="600" numberOfLines={1} style={{ flexShrink: 1 }}>{label}</Txt>
        {action && (
          <Pressable onPress={action.onPress} accessibilityRole="button" accessibilityLabel={action.label} hitSlop={6}
            style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 28, paddingHorizontal: 10, borderRadius: 14, backgroundColor: t.colors.surfaceAlt }, pressed && { opacity: 0.6 }]}>
            {action.icon && <Ionicons name={action.icon} size={14} color={action.color ?? c} />}
            <Txt size="sm" weight="700" color={action.color ?? c}>{action.label}</Txt>
          </Pressable>
        )}
      </View>
    </Presence>
  )
}
