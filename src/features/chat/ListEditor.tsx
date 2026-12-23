import { useState } from 'react'
import { Modal, View, FlatList, Pressable, KeyboardAvoidingView, Platform } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row, Field, Button, IconButton } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useParT } from '../../core/i18n/extra/parity'
import { useChatExtras } from './chatExtras'

type ChatOpt = { key: string; name: string; kind: 'direct' | 'group'; peerId: string }

/** Create or edit a custom chat list (WhatsApp "Lists"): a name and the chats in it. */
export function ListEditor({ initial, chats, onClose, onSaved }: { initial: { id: string | null; name: string }; chats: ChatOpt[]; onClose: () => void; onSaved: (id: string) => void }) {
  const t = useTheme()
  const par = useParT()
  const existing = useChatExtras((s) => (initial.id ? s.lists.find((l) => l.id === initial.id) : undefined))
  const [name, setName] = useState(initial.name)
  const [picked, setPicked] = useState<string[]>(existing?.keys ?? [])
  const [q, setQ] = useState('')
  const shown = chats.filter((c) => c.name && c.name.toLowerCase().includes(q.trim().toLowerCase()))
  function save() {
    const st = useChatExtras.getState()
    let id = initial.id
    if (!id) id = st.createList(name, picked)
    else {
      st.renameList(id, name)
      const cur = st.lists.find((l) => l.id === id)?.keys ?? []
      for (const k of cur) if (!picked.includes(k)) st.toggleInList(id, k)
      for (const k of picked) if (!cur.includes(k)) st.toggleInList(id, k)
    }
    onSaved(id)
  }
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: t.colors.overlay }}>
        <View style={{ maxHeight: '88%', backgroundColor: t.colors.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: t.spacing.lg, gap: 10 }}>
          <Row><Txt weight="800" size="lg" style={{ flex: 1 }}>{par(initial.id ? 'par.ls.edit' : 'par.ls.new')}</Txt><IconButton name="close" onPress={onClose} /></Row>
          <Txt size="sm" muted>{par('par.ls.hint')}</Txt>
          <Field label={par('par.ls.name')} value={name} onChangeText={setName} maxLength={40} placeholder={par('par.ls.namePh')} />
          <Field placeholder={par('par.ls.search')} value={q} onChangeText={setQ} />
          <FlatList
            data={shown}
            keyExtractor={(c) => c.key}
            style={{ maxHeight: 320 }}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => {
              const on = picked.includes(item.key)
              return (
                <Pressable onPress={() => setPicked((p) => (on ? p.filter((k) => k !== item.key) : [...p, item.key]))} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
                  style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }, pressed && { opacity: 0.6 }]}>
                  <Ionicons name={on ? 'checkbox' : 'square-outline'} size={22} color={on ? t.colors.primary : t.colors.textFaint} />
                  <Ionicons name={item.kind === 'group' ? 'people' : 'person'} size={16} color={t.colors.textMuted} />
                  <Txt style={{ flex: 1 }} numberOfLines={1}>{item.name}</Txt>
                </Pressable>
              )
            }}
          />
          <Button title={par('par.ls.save', { n: picked.length })} variant="gradient" onPress={save} disabled={!name.trim()} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}
