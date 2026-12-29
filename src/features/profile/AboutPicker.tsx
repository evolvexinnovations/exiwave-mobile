import { useState } from 'react'
import { View, Pressable, Modal, ScrollView } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Field } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useT } from '../../core/i18n'
import { ABOUT_PRESETS, presetOf, useT1229 } from '../../core/i18n/extra/tester1229'

/**
 * 29 Dec (tester row 47): About as a dropdown — ten ready statuses ("Hey, I'm available!", "Away for a while", …) and
 * "Custom status", which shows the text box to write your own. Whatever is chosen is saved with the profile's Save.
 * The field is always mounted (hidden when a preset is chosen) so nothing is added or removed under Fabric.
 */
export function AboutPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const t = useTheme()
  const tr = useT()
  const t9 = useT1229()
  const [open, setOpen] = useState(false)
  const [customPicked, setCustomPicked] = useState(false)
  const preset = presetOf(value)
  const custom = customPicked || (!preset && !!value.trim())
  const shown = preset ? t9(preset) : custom ? t9('ab.custom') : t9('ab.choose')
  return (
    <View style={{ gap: 6 }}>
      <Txt size="sm" muted weight="600">{tr('profile.about')}</Txt>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={`${tr('profile.about')}: ${preset ? t9(preset) : value || t9('ab.choose')}`}
        style={({ pressed }) => [{ minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surfaceAlt, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 8 }, pressed && { opacity: 0.8 }]}>
        <Txt style={{ flex: 1 }} numberOfLines={1} muted={!preset && !custom}>{shown}</Txt>
        <Ionicons name="chevron-down" size={18} color={t.colors.textMuted} />
      </Pressable>
      <View collapsable={false} style={custom ? undefined : { height: 0, overflow: 'hidden', opacity: 0 }} pointerEvents={custom ? 'auto' : 'none'}>
        <Field value={preset ? '' : value} onChangeText={onChange} placeholder={t9('ab.customHint')} maxLength={200} multiline
          style={{ height: undefined, minHeight: 64, paddingTop: 12, paddingBottom: 12, textAlignVertical: 'top' }} />
      </View>
      <Modal visible={open} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setOpen(false)}>
        <Pressable onPress={() => setOpen(false)} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'center', padding: 24 }}>
          <Pressable onPress={() => {}} style={{ maxHeight: '80%', backgroundColor: t.colors.card, borderRadius: 18, borderWidth: 1, borderColor: t.colors.border, paddingVertical: 8 }}>
            <Txt weight="800" size="md" style={{ paddingHorizontal: 18, paddingVertical: 10 }}>{t9('ab.choose')}</Txt>
            <ScrollView>
              {ABOUT_PRESETS.map((k) => {
                const on = preset === k && !customPicked
                return (
                  <Pressable key={k} onPress={() => { setCustomPicked(false); onChange(t9(k)); setOpen(false) }} accessibilityRole="radio" accessibilityState={{ checked: on }}
                    style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 12 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                    <Txt style={{ flex: 1 }} weight={on ? '700' : '500'} color={on ? t.colors.primary : undefined}>{t9(k)}</Txt>
                    <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={on ? t.colors.primary : t.colors.textFaint} />
                  </Pressable>
                )
              })}
              <Pressable onPress={() => { setCustomPicked(true); if (preset) onChange(''); setOpen(false) }} accessibilityRole="radio" accessibilityState={{ checked: custom }}
                style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingVertical: 12, borderTopWidth: 1, borderTopColor: t.colors.border }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                <Ionicons name="create-outline" size={20} color={t.colors.primary} />
                <Txt style={{ flex: 1 }} weight="700" color={t.colors.primary}>{t9('ab.custom')}</Txt>
                <Ionicons name={custom ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={custom ? t.colors.primary : t.colors.textFaint} />
              </Pressable>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  )
}
