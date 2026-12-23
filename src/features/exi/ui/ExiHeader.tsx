import { View, Pressable } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../../ui/components'
import { useTheme, FEATURE, BRAND } from '../../../ui/theme'
import { Orb, type OrbMood } from './Orb'

/**
 * Compact header: the orb, the name, and a quiet dot that reports Exi's state without words
 * (grey ready, cyan listening, violet thinking, pink speaking, amber waiting, red failed).
 * The words live in the status pill above the input; here the dot only needs to be noticed.
 */
export type HeaderState = 'ready' | 'listening' | 'thinking' | 'speaking' | 'waiting' | 'failed'

export function ExiHeader({ state, stateLabel, subtitle, chips }: { state: HeaderState; stateLabel: string; subtitle?: string; chips: { key: string; icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; a11y?: string }[] }) {
  const t = useTheme()
  const dot: Record<HeaderState, string> = { ready: t.colors.textFaint, listening: BRAND.cyan, thinking: BRAND.violet, speaking: FEATURE.exi, waiting: '#F59E0B', failed: t.colors.danger }
  const mood: OrbMood = state === 'thinking' ? 'thinking' : state === 'listening' ? 'listening' : state === 'speaking' ? 'speaking' : 'idle'
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: t.spacing.lg, paddingTop: t.spacing.sm, paddingBottom: t.spacing.md, gap: 12, minHeight: 64 }}>
      <View style={{ width: 46, height: 46, borderRadius: 23, borderWidth: 1.5, borderColor: `rgba(${BRAND.accentRgb},0.7)`, alignItems: 'center', justifyContent: 'center', shadowColor: BRAND.violet, shadowOpacity: 0.6, shadowRadius: 10, shadowOffset: { width: 0, height: 0 }, elevation: 4 }}>
        <Orb size={34} mood={mood} />
      </View>
      <View style={{ flex: 1 }} accessible accessibilityRole="header" accessibilityLabel={`Exi, ${stateLabel}`}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
          <Txt size="xl" weight="800" style={{ letterSpacing: -0.4 }}>Exi</Txt>
          <Ionicons name="sparkles" size={16} color={BRAND.purple} />
          <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: dot[state], marginTop: 2 }} />
        </View>
        {!!subtitle && <Txt size="xs" muted numberOfLines={1}>{subtitle}</Txt>}
      </View>
      {chips.map((c) => (
        <Pressable key={c.key} onPress={c.onPress} accessibilityRole="button" accessibilityLabel={c.a11y ?? c.label} hitSlop={6}
          style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, borderRadius: 18, paddingHorizontal: 12, backgroundColor: t.colors.accentSoft, borderWidth: 1, borderColor: `rgba(${BRAND.accentRgb},0.5)`, maxWidth: 170 }, pressed && { opacity: 0.7 }]}>
          <Ionicons name={c.icon} size={14} color={BRAND.purple} />
          <Txt weight="600" size="sm" numberOfLines={1} style={{ flexShrink: 1 }}>{c.label}</Txt>
        </Pressable>
      ))}
    </View>
  )
}
