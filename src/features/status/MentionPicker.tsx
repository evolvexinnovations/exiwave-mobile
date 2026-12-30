import { useMemo, useState } from 'react'
import { View, Modal, Pressable, FlatList, TextInput, Platform } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row, IconButton } from '../../ui/components'
import { PeerAvatar } from '../../ui/PhotoAvatar'
import { useTheme } from '../../ui/theme'
import { useContacts } from '../../hooks/useMe'
import { useR8T } from '../../core/i18n/extra/round8more'
import { toggleMention, MAX_MENTIONS } from './mentionsModel'

/** Pick up to 10 contacts to mention in a status. */
export function MentionPicker({ visible, initial, onClose, onDone }: { visible: boolean; initial: string[]; onClose: () => void; onDone: (ids: string[]) => void }) {
  if (!visible) return null
  return <PickerBody initial={initial} onClose={onClose} onDone={onDone} />
}

function PickerBody({ initial, onClose, onDone }: { initial: string[]; onClose: () => void; onDone: (ids: string[]) => void }) {
  const t = useTheme()
  const r8 = useR8T()
  const { contacts, nameOf } = useContacts()
  const [picked, setPicked] = useState<string[]>(initial)
  const [q, setQ] = useState('')
  const [refused, setRefused] = useState(false)
  const list = useMemo(() => {
    const term = q.trim().toLowerCase()
    return contacts.filter((c) => !!c.userId && !c.blocked && (!term || nameOf(c.userId).toLowerCase().includes(term)))
      .sort((a, b) => nameOf(a.userId).localeCompare(nameOf(b.userId)))
  }, [contacts, q]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: t.colors.bg, paddingTop: Platform.OS === 'ios' ? 50 : 30 }}>
        <Row style={{ paddingHorizontal: 8, paddingBottom: 8 }}>
          <IconButton name="close" onPress={onClose} label={r8('r8.cl.cancel')} />
          <View style={{ flex: 1 }}>
            <Txt weight="800" size="lg">{r8('r8.sm.pick')}</Txt>
            <Txt size="xs" muted>{picked.length}/{MAX_MENTIONS}</Txt>
          </View>
          <Pressable onPress={() => onDone(picked)} accessibilityRole="button" style={{ paddingHorizontal: 16, paddingVertical: 8, borderRadius: 18, backgroundColor: t.colors.primary, marginRight: 8 }}>
            <Txt weight="800" color="#fff">{r8('r8.sm.done')}</Txt>
          </Pressable>
        </Row>
        <Txt size="sm" muted style={{ paddingHorizontal: 16, paddingBottom: 8 }}>{r8('r8.sm.pickHint')}</Txt>
        <View style={{ marginHorizontal: 16, marginBottom: 8, height: 42, borderRadius: 14, backgroundColor: t.colors.surfaceAlt, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 8 }}>
          <Ionicons name="search" size={16} color={t.colors.textFaint} />
          <TextInput value={q} onChangeText={setQ} placeholder={r8('r8.sm.search')} placeholderTextColor={t.colors.textFaint} style={{ flex: 1, color: t.colors.text, fontSize: t.font.md, paddingVertical: 0 }} />
        </View>
        {refused && <Txt size="sm" color={t.colors.danger} style={{ paddingHorizontal: 16, paddingBottom: 6 }}>{r8('r8.sm.max')}</Txt>}
        <FlatList
          data={list}
          keyExtractor={(c) => c.userId}
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => {
            const on = picked.includes(item.userId)
            return (
              <Pressable onPress={() => { const r = toggleMention(picked, item.userId); setPicked(r.list); setRefused(r.refused) }} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
                style={({ pressed }) => [{ paddingHorizontal: 16, paddingVertical: 10 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                <Row>
                  <PeerAvatar name={nameOf(item.userId)} id={item.userId} size={42} />
                  <Txt weight="600" style={{ flex: 1 }} numberOfLines={1}>{nameOf(item.userId)}</Txt>
                  <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={on ? t.colors.primary : t.colors.textFaint} />
                </Row>
              </Pressable>
            )
          }}
        />
      </View>
    </Modal>
  )
}
