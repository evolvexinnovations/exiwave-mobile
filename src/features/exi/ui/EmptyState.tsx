import { View, ScrollView, Pressable } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../../ui/components'
import { useTheme, FEATURE } from '../../../ui/theme'
import { Orb } from './Orb'
import { tint } from './tint'

export interface Suggestion { key: string; icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }

/**
 * First thing a person sees when there is no conversation: the orb, a greeting by first name, and
 * prompts that really work with the backend. Chips sit in two rows that scroll together sideways,
 * so six prompts fit without a wall of buttons and long te/ta/hi labels never wrap awkwardly.
 */
export function EmptyState({ greeting, prompt, suggestions }: { greeting: string; prompt: string; suggestions: Suggestion[] }) {
  const t = useTheme()
  const half = Math.ceil(suggestions.length / 2)
  const rows = [suggestions.slice(0, half), suggestions.slice(half)]
  return (
    <View style={{ paddingTop: t.spacing.xl, gap: t.spacing.lg }}>
      <View style={{ alignItems: 'center', gap: t.spacing.md }}>
        <Orb size={112} />
        <View style={{ alignItems: 'center', gap: 4, paddingHorizontal: t.spacing.lg }}>
          <Txt size="display" weight="700" style={{ textAlign: 'center', letterSpacing: -0.5 }}>{greeting}</Txt>
          <Txt muted size="lg" style={{ textAlign: 'center' }}>{prompt}</Txt>
        </View>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: t.spacing.lg, gap: 10 }} style={{ marginHorizontal: -t.spacing.lg }}>
        <View style={{ gap: 10 }}>
          {rows.map((row, i) => (
            <View key={i} style={{ flexDirection: 'row', gap: 10 }}>
              {row.map((s) => (
                <Pressable key={s.key} onPress={s.onPress} accessibilityRole="button" accessibilityLabel={s.label}
                  style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46, paddingLeft: 10, paddingRight: 16, borderRadius: 23, backgroundColor: t.colors.card, borderWidth: 0.5, borderColor: t.colors.border, maxWidth: 300 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                  <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: tint(FEATURE.exi, t.dark), alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name={s.icon} size={16} color={FEATURE.exi} />
                  </View>
                  <Txt weight="600" size="sm" numberOfLines={2} style={{ flexShrink: 1 }}>{s.label}</Txt>
                </Pressable>
              ))}
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  )
}
