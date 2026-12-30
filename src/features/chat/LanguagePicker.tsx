import { useState } from 'react'
import { View, Pressable, TextInput } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { LANGUAGE_NAMES, LANGUAGE_NATIVE, MAX_LANGUAGES, searchLanguages } from './languages'
import { useProfile1215T } from '../../core/i18n/extra/profile1215'

/**
 * 15 Dec (owner): pick the languages you speak by searching — picked ones show as chips with ×, and typing
 * ("a", "tel", "తె") lists matching languages to tap. Replaces the wall of 39 chips.
 */
export function LanguagePicker({ value, onChange }: { value: string[]; onChange: (next: string[]) => void }) {
  const t = useTheme()
  const p = useProfile1215T()
  const [q, setQ] = useState('')
  const full = value.length >= MAX_LANGUAGES
  const hits = full ? [] : searchLanguages(q, value)
  const add = (c: string) => { if (!value.includes(c) && value.length < MAX_LANGUAGES) onChange([...value, c]); setQ('') }
  const remove = (c: string) => onChange(value.filter((x) => x !== c))
  return (
    <View style={{ gap: 10 }}>
      {value.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {value.map((c) => (
            <Pressable key={c} onPress={() => remove(c)} accessibilityRole="button" accessibilityLabel={p('pf15.remove', { name: LANGUAGE_NAMES[c] ?? c })}
              style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 12, paddingRight: 8, height: 34, borderRadius: t.radius.pill, backgroundColor: t.colors.primary }, pressed && { opacity: 0.8 }]}>
              <Txt size="sm" weight="700" color="#fff">{LANGUAGE_NAMES[c] ?? c.toUpperCase()}</Txt>
              <Ionicons name="close-circle" size={17} color="rgba(255,255,255,0.9)" />
            </Pressable>
          ))}
        </View>
      )}
      {full ? (
        <Txt size="xs" faint>{p('pf15.full', { n: MAX_LANGUAGES })}</Txt>
      ) : (
        <View style={{ borderRadius: 14, borderWidth: 1, borderColor: q ? t.colors.primary : t.colors.border, backgroundColor: t.colors.surface, overflow: 'hidden' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, height: 46 }}>
            <Ionicons name="search" size={18} color={t.colors.textFaint} />
            <TextInput value={q} onChangeText={setQ} placeholder={p('pf15.search')} placeholderTextColor={t.colors.textFaint}
              autoCorrect={false} autoCapitalize="none" returnKeyType="done"
              onSubmitEditing={() => { if (hits[0]) add(hits[0]) }}
              style={{ flex: 1, color: t.colors.text, fontSize: t.font.md }} accessibilityLabel={p('pf15.search')} />
            {q.length > 0 && <Pressable onPress={() => setQ('')} hitSlop={8} accessibilityRole="button"><Ionicons name="close-circle" size={18} color={t.colors.textFaint} /></Pressable>}
          </View>
          {q.trim().length > 0 && (
            <View style={{ borderTopWidth: 1, borderTopColor: t.colors.border }}>
              {hits.length === 0
                ? <Txt size="sm" muted style={{ padding: 12 }}>{p('pf15.none', { q: q.trim() })}</Txt>
                : hits.map((c, i) => (
                  <Pressable key={c} onPress={() => add(c)} accessibilityRole="button" accessibilityLabel={p('pf15.add', { name: LANGUAGE_NAMES[c] ?? c })}
                    style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 11 }, i > 0 && { borderTopWidth: 1, borderTopColor: t.colors.border }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                    <View style={{ minWidth: 34, height: 22, borderRadius: 6, paddingHorizontal: 5, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
                      <Txt style={{ fontSize: 10, lineHeight: 13 }} weight="800">{c.toUpperCase()}</Txt>
                    </View>
                    <Txt weight="600" style={{ flex: 1 }} numberOfLines={1}>{LANGUAGE_NAMES[c]}
                      {LANGUAGE_NATIVE[c] && LANGUAGE_NATIVE[c] !== LANGUAGE_NAMES[c] ? <Txt muted>{`  ${LANGUAGE_NATIVE[c]}`}</Txt> : null}
                    </Txt>
                    <Ionicons name="add-circle-outline" size={20} color={t.colors.primary} />
                  </Pressable>
                ))}
            </View>
          )}
        </View>
      )}
    </View>
  )
}
