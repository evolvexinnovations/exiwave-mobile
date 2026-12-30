import { useState } from 'react'
import { Pressable, TextInput, View } from 'react-native'
import { Modal } from '../../ui/SheetModal'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useChatPrefs } from './chatPrefs'
import { useChatExtras, MAX_LISTS } from './chatExtras'
import { useT28 } from '../../core/i18n/extra/tester1228'

/**
 * 28 Dec (tester rows 5–7): a group's ⋮ → Add to list. Favourites and each of my lists can be ticked on and off;
 * New list asks for a name, creates it with this chat in it. Same lists / favourites as the chat list filters.
 */
export function AddToListSheet({ chatKey, onClose }: { chatKey: string; onClose: () => void }) {
  const t = useTheme()
  const t28 = useT28()
  const fav = useChatPrefs((s) => s.favorites.includes(chatKey))
  const lists = useChatExtras((s) => s.lists)
  const [naming, setNaming] = useState(false)
  const [name, setName] = useState('')
  const full = lists.length >= MAX_LISTS

  function save() {
    const n = name.trim()
    if (!n || full) return
    useChatExtras.getState().createList(n, [chatKey])
    setName(''); setNaming(false)
  }
  const row = (key: string, icon: keyof typeof Ionicons.glyphMap, label: string, on: boolean, onPress: () => void) => (
    <Pressable key={key} onPress={onPress} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={label}
      style={({ pressed }) => [{ paddingHorizontal: 20, paddingVertical: 13 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Row gap={16}>
        <Ionicons name={icon} size={22} color={t.colors.textMuted} />
        <Txt style={{ flex: 1 }} numberOfLines={1}>{label}</Txt>
        <Ionicons name={on ? 'checkbox' : 'square-outline'} size={22} color={on ? t.colors.primary : t.colors.textFaint} />
      </Row>
    </Pressable>
  )
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: t.colors.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 10, paddingBottom: 24, borderWidth: 1, borderColor: t.colors.glassBorder }}>
          <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: t.colors.border, marginBottom: 10 }} />
          <Txt weight="800" size="lg" style={{ paddingHorizontal: 20, paddingBottom: 6 }}>{t28('t28.list.title')}</Txt>
          {row('fav', fav ? 'heart' : 'heart-outline', t28('t28.list.favourites'), fav, () => useChatPrefs.getState().toggleFavorite(chatKey))}
          {lists.map((l) => row(l.id, 'list-outline', l.name, l.keys.includes(chatKey), () => useChatExtras.getState().toggleInList(l.id, chatKey)))}
          {/* Not flattenable: its children change (button ↔ name box). */}
          <View collapsable={false} style={{ paddingHorizontal: 20, paddingTop: 6 }}>
            {naming ? (
              <Row gap={10}>
                <TextInput autoFocus value={name} onChangeText={setName} placeholder={t28('t28.list.name')} placeholderTextColor={t.colors.textFaint} maxLength={40}
                  onSubmitEditing={save} returnKeyType="done" accessibilityLabel={t28('t28.list.name')}
                  style={{ flex: 1, height: 44, borderRadius: 12, borderWidth: 1, borderColor: t.colors.border, paddingHorizontal: 12, color: t.colors.text }} />
                <Pressable onPress={save} disabled={!name.trim()} accessibilityRole="button" style={{ height: 44, paddingHorizontal: 16, borderRadius: 12, backgroundColor: t.colors.primary, justifyContent: 'center', opacity: name.trim() ? 1 : 0.5 }}>
                  <Txt weight="700" color="#fff">{t28('t28.list.save')}</Txt>
                </Pressable>
              </Row>
            ) : (
              <Pressable onPress={() => setNaming(true)} disabled={full} accessibilityRole="button" style={{ paddingVertical: 10, opacity: full ? 0.5 : 1 }}>
                <Row gap={16}>
                  <Ionicons name="add-circle-outline" size={22} color={t.colors.primary} />
                  <Txt weight="700" color={t.colors.primary}>{t28('t28.list.new')}</Txt>
                </Row>
              </Pressable>
            )}
            {full && <Txt size="xs" faint style={{ marginTop: 4 }}>{t28('t28.list.full', { n: MAX_LISTS })}</Txt>}
          </View>
          <Pressable onPress={onClose} accessibilityRole="button" style={{ alignSelf: 'flex-end', marginTop: 10, marginRight: 20, paddingVertical: 8, paddingHorizontal: 14 }}>
            <Txt weight="800" color={t.colors.primary}>{t28('t28.list.done')}</Txt>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  )
}
