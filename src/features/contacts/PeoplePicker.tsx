import { useMemo, useState } from 'react'
import { FlatList, Pressable, View, TextInput, Alert } from 'react-native'
import { Modal } from '../../ui/SheetModal'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Header, Button } from '../../ui/components'
import { PeerAvatar } from '../../ui/PhotoAvatar'
import { useTheme, BRAND } from '../../ui/theme'
import { useContacts, OFFICIAL_ACCOUNT_ID } from '../../hooks/useMe'
import { errorMessage } from '../../shared/errors'
import { usePpT } from '../../core/i18n/extra/people1221'
import { candidates, matchPeople, allPicked, toggleAll, toggleOne } from './peoplePickerModel'

/**
 * Choose several people at once (21 Dec, tester row 1): a tick box on every contact, "Select all" for the
 * contacts shown (search narrows it), and one button that adds everyone picked together.
 * Used by: add members to a group, add members to a circle, invite people to a channel.
 */
export function PeoplePicker({ visible, exclude, title, actionLabel, onClose, onDone }: {
  visible: boolean
  /** Already in (members) — not offered. */
  exclude: Iterable<string>
  title?: string
  /** Button text for n picked, e.g. n => `Add ${n}`. */
  actionLabel?: (n: number) => string
  onClose: () => void
  /** Called with everyone picked. Throwing keeps the sheet open and shows the error. */
  onDone: (userIds: string[]) => Promise<void> | void
}) {
  const t = useTheme()
  const p = usePpT()
  const { contacts } = useContacts()
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  // Taken when the sheet opens and kept fixed until it closes: rows vanishing under a closing Modal crashed
  // Android's renderer (18 Dec crash report), e.g. when the people just added drop out of the "not yet in" list.
  const [people, setPeople] = useState<{ userId: string; name: string }[]>([])
  const snapshot = () => candidates(contacts, exclude, OFFICIAL_ACCOUNT_ID).map((c) => ({ userId: c.userId, name: c.alias || c.displayName || '' }))
  const shown = useMemo(() => matchPeople(people, q), [people, q])
  const everyone = allPicked(shown, picked)

  async function done() {
    if (busy || picked.size === 0) return
    setBusy(true)
    try { await onDone([...picked]) } catch (e) { Alert.alert(title ?? p('pp.title'), errorMessage(e)) } finally { setBusy(false) }
  }
  function reset() { setQ(''); setPicked(new Set()); setBusy(false); setPeople(snapshot()) }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} onShow={reset}>
      <Screen edges={['top', 'bottom']}>
        <Header title={title ?? p('pp.title')} subtitle={picked.size ? p('pp.selected', { n: picked.size }) : undefined} onBack={onClose} />
        <View style={{ paddingHorizontal: t.spacing.lg, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 46, borderRadius: 23, paddingHorizontal: 14, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.glassBorder }}>
            <Ionicons name="search" size={18} color={t.colors.textMuted} />
            <TextInput value={q} onChangeText={setQ} placeholder={p('pp.search')} placeholderTextColor={t.colors.textFaint} style={{ flex: 1, color: t.colors.text, fontSize: t.font.md }} accessibilityLabel={p('pp.search')} />
          </View>
          {shown.length > 0 && (
            <Pressable onPress={() => setPicked(toggleAll(shown, picked))} accessibilityRole="checkbox" accessibilityState={{ checked: everyone }}
              style={({ pressed }) => [{ paddingVertical: 8 }, pressed && { opacity: 0.6 }]}>
              <Row>
                <Ionicons name={everyone ? 'checkbox' : 'square-outline'} size={24} color={everyone ? BRAND.purple : t.colors.textMuted} />
                <Txt weight="700" style={{ flex: 1 }}>{everyone ? p('pp.clearAll') : p('pp.selectAll', { n: shown.length })}</Txt>
              </Row>
            </Pressable>
          )}
        </View>
        <FlatList
          data={shown}
          keyExtractor={(c) => c.userId}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: t.spacing.lg }}
          renderItem={({ item }) => {
            const on = picked.has(item.userId)
            return (
              <Pressable onPress={() => setPicked(toggleOne(picked, item.userId))} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={item.name}
                style={({ pressed }) => [{ paddingVertical: 9 }, pressed && { opacity: 0.6 }]}>
                <Row>
                  <Ionicons name={on ? 'checkbox' : 'square-outline'} size={24} color={on ? BRAND.purple : t.colors.textFaint} />
                  <PeerAvatar name={item.name} id={item.userId} size={44} />
                  <Txt weight="600" style={{ flex: 1 }} numberOfLines={1}>{item.name}</Txt>
                </Row>
              </Pressable>
            )
          }}
          ListEmptyComponent={<View style={{ paddingTop: 40, alignItems: 'center' }}><Txt faint>{people.length ? p('pp.noMatch') : p('pp.none')}</Txt></View>}
        />
        <View style={{ padding: t.spacing.lg }}>
          <Button title={picked.size ? (actionLabel ? actionLabel(picked.size) : p('pp.addN', { n: picked.size })) : p('pp.add')} disabled={picked.size === 0} loading={busy} onPress={() => { void done() }} />
        </View>
      </Screen>
    </Modal>
  )
}
