import { useMemo, useState } from 'react'
import { Modal, Pressable, ScrollView, TextInput, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../ui/components'
import { useTheme, BRAND } from '../../ui/theme'
import { PeerAvatar } from '../../ui/PhotoAvatar'
import { useContacts } from '../../hooks/useMe'
import { useGamesT, GradientButton } from './ui'
import { InviteToExiwaveRow } from './roomUi'
import { SHEET_MODAL_PROPS } from './sheetInsets'
import { GameSheetFrame } from './GameSheetFrame'

/** Multi-select ExiWave-contact list in a sheet (used to add invitees to an existing lobby). Friends who are not on ExiWave get the invite-link row. */
export function ContactMultiPicker({ visible, onClose, onDone, max, exclude, title, initial, doneLabel, allowEmpty, hideInvite }:
  { visible: boolean; onClose: () => void; onDone: (ids: string[]) => void | Promise<void>; max: number; exclude?: Set<string>; title: string
    /** Pre-selected ids (e.g. the current status audience). */ initial?: string[]; doneLabel?: string; allowEmpty?: boolean; hideInvite?: boolean }) {
  const t = useTheme()
  const g = useGamesT()
  const { contacts } = useContacts()
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  // Each time the sheet opens it starts from `initial` with an empty search (adjusted while rendering).
  const [wasVisible, setWasVisible] = useState(false)
  if (wasVisible !== visible) {
    setWasVisible(visible)
    if (visible) { setPicked(initial ? initial.slice(0, max) : []); setQ('') }
  }
  const list = useMemo(() => contacts.filter((c) => !c.blocked && !exclude?.has(c.userId) && (c.alias || c.displayName || '').toLowerCase().includes(q.trim().toLowerCase())).slice(0, 100), [contacts, exclude, q])
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= max ? p : [...p, id]))
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} {...SHEET_MODAL_PROPS}>
      <GameSheetFrame>
        <Row style={{ padding: t.spacing.lg, paddingBottom: 8 }}>
          <Txt size="xl" weight="800" style={{ flex: 1 }}>{title}</Txt>
          <Txt size="xs" weight="700" color={BRAND.violet}>{picked.length}/{max}</Txt>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={g('rooms.cancel')} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="close" size={26} color={t.colors.text} /></Pressable>
        </Row>
        <View style={{ paddingHorizontal: t.spacing.lg }}>
          <Row style={{ backgroundColor: t.colors.surface, borderRadius: 12, paddingHorizontal: 12, borderWidth: 0.5, borderColor: t.colors.border }}>
            <Ionicons name="search" size={18} color={t.colors.textFaint} />
            <TextInput value={q} onChangeText={setQ} placeholder={g('games.searchContacts')} placeholderTextColor={t.colors.textFaint} style={{ flex: 1, height: 44, color: t.colors.text, fontSize: 15 }} />
          </Row>
        </View>
        <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: 4 }} keyboardShouldPersistTaps="handled">
          {list.length === 0 && <Txt size="sm" muted>{q ? g('bg.noMatch') : g('bg.noContactsHint')}</Txt>}
          {list.map((c) => {
            const name = c.alias || c.displayName || '?'
            const sel = picked.includes(c.userId)
            return (
              <Pressable key={c.userId} onPress={() => toggle(c.userId)} accessibilityRole="checkbox" accessibilityState={{ checked: sel }} style={{ paddingVertical: 8, paddingHorizontal: 8, minHeight: 56, borderRadius: 12, backgroundColor: sel ? 'rgba(124,58,237,0.08)' : 'transparent' }}>
                <Row>
                  <PeerAvatar id={c.userId} name={name} size={40} />
                  <Txt weight="700" style={{ flex: 1 }} numberOfLines={1}>{name}</Txt>
                  <Ionicons name={sel ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={sel ? BRAND.violet : t.colors.textFaint} />
                </Row>
              </Pressable>
            )
          })}
          {!hideInvite && <View style={{ marginTop: 8 }}><InviteToExiwaveRow /></View>}
        </ScrollView>
        <View style={{ padding: t.spacing.lg }}>
          <GradientButton title={busy ? g('games.sending') : doneLabel ?? g('rooms.inviteFriends')} disabled={(!allowEmpty && picked.length === 0) || busy}
            onPress={async () => { setBusy(true); try { await onDone(picked) } finally { setBusy(false) } }} />
        </View>
      </GameSheetFrame>
    </Modal>
  )
}
