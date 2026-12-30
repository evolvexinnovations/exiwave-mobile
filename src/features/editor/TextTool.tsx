import { useState } from 'react'
import { View, Modal, Pressable, TextInput, ScrollView } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useREditorT } from '../../core/i18n/extra/r1123Editor'
import { DRAW_COLORS, TEXT_SIZES, type TextBg, type TextOverlay } from './editModel'

export type TextDraft = Pick<TextOverlay, 'text' | 'color' | 'size' | 'bg' | 'bgColor'>
export const NEW_TEXT: TextDraft = { text: '', color: '#FFFFFF', size: TEXT_SIZES[1], bg: 'none', bgColor: '#000000' }

/**
 * Typing a text overlay (rows 84, 92): the text is typed near the top (so the keyboard never covers it), with its
 * colour, size and background (none / colour / soft) shown live. Done places it; an empty text removes it.
 */
export function TextTool({ visible, initial, onDone, onCancel }: { visible: boolean; initial: TextDraft; onDone: (d: TextDraft) => void; onCancel: () => void }) {
  const t = useTheme()
  const tr = useREditorT()
  const insets = useSafeAreaInsets()
  const [d, setD] = useState<TextDraft>(initial)
  const [openFor, setOpenFor] = useState<TextDraft | null>(null)
  if (visible && openFor !== initial) { setOpenFor(initial); setD(initial) }
  if (!visible && openFor) setOpenFor(null)

  const nextBg = (b: TextBg): TextBg => (b === 'none' ? 'solid' : b === 'solid' ? 'soft' : 'none')
  // Solid background: the text colour becomes the box colour and the text turns black/white for contrast.
  const bgLabel = d.bg === 'none' ? tr('red.text.bgNone') : d.bg === 'solid' ? tr('red.text.bgSolid') : tr('red.text.bgSoft')
  const previewBg = d.bg === 'solid' ? d.bgColor : d.bg === 'soft' ? 'rgba(0,0,0,0.55)' : 'transparent'
  const fs = Math.round(16 + d.size * 160)

  const pickColor = (c: string) => setD((x) => (x.bg === 'solid' ? { ...x, bgColor: c, color: c === '#FFFFFF' || c === '#FACC15' ? '#000000' : '#FFFFFF' } : { ...x, color: c }))

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', paddingTop: insets.top + 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 8 }}>
          <Pressable onPress={onCancel} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr('red.cancel')} style={{ padding: 8 }}>
            <Ionicons name="close" size={26} color="#fff" />
          </Pressable>
          <View style={{ flex: 1 }} />
          <Pressable onPress={() => setD((x) => ({ ...x, bg: nextBg(x.bg), ...(x.bg === 'none' ? { bgColor: x.color, color: x.color === '#FFFFFF' || x.color === '#FACC15' ? '#000000' : '#FFFFFF' } : x.bg === 'solid' ? { color: x.bgColor } : {}) }))}
            accessibilityRole="button" accessibilityLabel={bgLabel}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.16)' }}>
            <Ionicons name={d.bg === 'none' ? 'text-outline' : d.bg === 'solid' ? 'square' : 'square-outline'} size={16} color="#fff" />
            <Txt size="xs" weight="700" color="#fff">{bgLabel}</Txt>
          </Pressable>
          <Pressable onPress={() => onDone(d)} accessibilityRole="button" accessibilityLabel={tr('red.done')}
            style={{ paddingHorizontal: 16, height: 36, borderRadius: 18, backgroundColor: t.colors.primary, alignItems: 'center', justifyContent: 'center' }}>
            <Txt weight="800" color="#fff">{tr('red.done')}</Txt>
          </Pressable>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" style={{ flexGrow: 0, marginTop: 10 }} contentContainerStyle={{ gap: 10, paddingHorizontal: 14, alignItems: 'center' }}>
          {DRAW_COLORS.map((c) => {
            const on = (d.bg === 'solid' ? d.bgColor : d.color) === c
            return <Pressable key={c} onPress={() => pickColor(c)} accessibilityRole="radio" accessibilityState={{ checked: on }} hitSlop={4}
              style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c, borderWidth: on ? 3 : 1.5, borderColor: on ? t.colors.primary : 'rgba(255,255,255,0.7)' }} />
          })}
          <View style={{ width: 1, height: 24, backgroundColor: 'rgba(255,255,255,0.3)' }} />
          {TEXT_SIZES.map((s, i) => {
            const on = d.size === s
            return (
              <Pressable key={s} onPress={() => setD((x) => ({ ...x, size: s }))} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${tr('red.text.size')} ${i + 1}`}
                style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? '#fff' : 'rgba(255,255,255,0.14)' }}>
                <Txt weight="800" color={on ? '#000' : '#fff'} style={{ fontSize: 11 + i * 3 }}>A</Txt>
              </Pressable>
            )
          })}
        </ScrollView>
        <View style={{ alignItems: 'center', paddingHorizontal: 20, paddingTop: 24 }}>
          <View style={{ backgroundColor: previewBg, borderRadius: fs * 0.28, paddingHorizontal: d.bg === 'none' ? 0 : fs * 0.3, paddingVertical: d.bg === 'none' ? 0 : fs * 0.12, maxWidth: '100%' }}>
            <TextInput value={d.text} onChangeText={(v) => setD((x) => ({ ...x, text: v.slice(0, 500) }))} autoFocus multiline placeholder={tr('red.text.placeholder')} placeholderTextColor="rgba(255,255,255,0.5)"
              style={{ color: d.color, fontSize: fs, fontWeight: '700', textAlign: 'center', minWidth: 120, maxHeight: 220, padding: 0, includeFontPadding: false }}
              accessibilityLabel={tr('red.text')} />
          </View>
        </View>
      </View>
    </Modal>
  )
}
