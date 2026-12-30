import { useMemo, useState } from 'react'
import { PeerAvatar } from '../../ui/PhotoAvatar'
import { FlatList, Pressable, TextInput } from 'react-native'
import { Modal } from '../../ui/SheetModal'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, IconButton, Button } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useContacts } from '../../hooks/useMe'
import { useBroadcasts, MAX_BROADCAST_RECIPIENTS } from './broadcasts'
import { useParT } from '../../core/i18n/extra/parity'
import { useT } from '../../core/i18n'

/** Pick the people on a broadcast list (create or edit). */
export function NewBroadcast({ visible, onClose, onCreated, initial }: { visible: boolean; onClose: () => void; onCreated: (id: string) => void; initial?: { id: string; name: string; userIds: string[] } }) {
  const t = useTheme()
  const par = useParT()
  const tr = useT()
  const { contacts } = useContacts()
  const create = useBroadcasts((s) => s.create)
  const update = useBroadcasts((s) => s.update)
  const [name, setName] = useState(initial?.name ?? '')
  const [picked, setPicked] = useState<string[]>(initial?.userIds ?? [])
  const [q, setQ] = useState('')
  const shown = useMemo(() => contacts.filter((c) => !c.blocked && (!q.trim() || (c.alias || c.displayName || '').toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()))), [contacts, q])
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= MAX_BROADCAST_RECIPIENTS ? p : [...p, id]))
  function save() {
    if (picked.length < 1) return
    const label = name.trim() || picked.map((id) => contacts.find((c) => c.userId === id)?.alias || contacts.find((c) => c.userId === id)?.displayName || '').filter(Boolean).slice(0, 3).join(', ')
    if (initial) { update(initial.id, { name: label, userIds: picked }); onCreated(initial.id) } else onCreated(create(label, picked))
    setName(''); setPicked([]); setQ('')
  }
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <Screen padded>
        <Row style={{ paddingVertical: t.spacing.md }}>
          <Txt size="xl" weight="800" style={{ flex: 1 }}>{par('par.bc.new')}</Txt>
          <Txt size="sm" muted>{picked.length}</Txt>
          <IconButton name="close" onPress={onClose} />
        </Row>
        <TextInput value={name} onChangeText={setName} placeholder={par('par.bc.name')} placeholderTextColor={t.colors.textFaint} accessibilityLabel={par('par.bc.name')}
          style={{ color: t.colors.text, fontSize: t.font.md, backgroundColor: t.colors.surface, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 8 }} />
        <TextInput value={q} onChangeText={setQ} placeholder={tr('common.search')} placeholderTextColor={t.colors.textFaint} accessibilityLabel={tr('common.search')}
          style={{ color: t.colors.text, fontSize: t.font.md, backgroundColor: t.colors.surface, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 8 }} />
        <FlatList data={shown} keyExtractor={(c) => c.userId} renderItem={({ item }) => (
          <Pressable onPress={() => toggle(item.userId)} accessibilityRole="checkbox" accessibilityState={{ checked: picked.includes(item.userId) }} style={{ paddingVertical: 9 }}>
            <Row>
              <PeerAvatar name={item.alias || item.displayName} id={item.userId} size={42} />
              <Txt weight="600" style={{ flex: 1 }} numberOfLines={1}>{item.alias || item.displayName || tr('common.exiUser')}</Txt>
              <Ionicons name={picked.includes(item.userId) ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={picked.includes(item.userId) ? t.colors.primary : t.colors.textFaint} />
            </Row>
          </Pressable>
        )} />
        <Button title={par('par.bc.recipients', { n: picked.length })} variant="gradient" disabled={picked.length < 1} onPress={save} style={{ marginVertical: 12 }} />
      </Screen>
    </Modal>
  )
}
