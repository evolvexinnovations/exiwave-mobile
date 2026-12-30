import { useEffect, useMemo, useRef, useState } from 'react'
import { PeerAvatar } from '../ui/PhotoAvatar'
import { View, FlatList, Pressable, Alert, Keyboard } from 'react-native'
import { useRouter } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Header, Field, Button, Empty } from '../ui/components'
import { errorMessage } from '../shared/errors'
import { useTheme, BRAND } from '../ui/theme'
import { useContacts, OFFICIAL_ACCOUNT_ID } from '../hooks/useMe'
import { groupsApi } from '../modules/groups'
import { useT } from '../core/i18n'
import { useW8T } from '../core/i18n/extra/wave8'
import type { GroupView } from '../modules/types'
import { usePpT } from '../core/i18n/extra/people1221'
import { candidates, allPicked, toggleAll } from '../features/contacts/peoplePickerModel'

export default function NewGroup() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const qc = useQueryClient()
  const { contacts } = useContacts()
  const [name, setName] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const w = useW8T()
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])

  const toggle = (id: string) => setSelected((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  // 21 Dec (tester row 1): tick boxes and "Select all" — everyone picked is added when the group is created.
  const pp = usePpT()
  const people = useMemo(() => candidates(contacts, [], OFFICIAL_ACCOUNT_ID).map((c) => ({ ...c, name: c.alias || c.displayName || '' })), [contacts])
  const picked = useMemo(() => new Set(selected), [selected])
  const everyone = allPicked(people, picked)

  async function create() {
    if (busy) return
    const groupName = name.trim()
    if (!groupName) { Alert.alert(tr('newGroup.failed'), w('w8.group.nameRequired')); return }
    setBusy(true)
    let created: GroupView | null = null
    try {
      created = await groupsApi.create({ name: groupName.slice(0, 80), inviteUserIds: [...new Set(selected)] })
    } catch (e) {
      if (alive.current) setBusy(false)
      Alert.alert(tr('newGroup.failed'), errorMessage(e, w('w8.group.createFailed')))
      return
    }
    if (!created?.id) { if (alive.current) setBusy(false); Alert.alert(tr('newGroup.failed'), w('w8.group.createFailed')); return }
    // Seed the cache so the new chat's header has the name/avatar immediately, then open it.
    qc.setQueryData(['group', created.id], created)
    void qc.invalidateQueries({ queryKey: ['groups'] })
    Keyboard.dismiss()
    const id = created.id
    // Navigate on the next frame, after this screen has finished its own state update.
    requestAnimationFrame(() => router.replace({ pathname: '/chat/[id]', params: { id, kind: 'group' } }))
  }

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title={tr('menu.newGroup')} onBack={() => router.back()} />
      <View style={{ paddingHorizontal: t.spacing.lg, gap: t.spacing.md }}>
        <Field label={tr('group.name')} value={name} onChangeText={setName} placeholder={tr('newGroup.placeholder')} autoFocus />
        <Row>
          <Txt size="sm" muted weight="600" style={{ flex: 1 }}>{tr('newGroup.addMembers')} ({selected.length})</Txt>
          {people.length > 0 && (
            <Pressable onPress={() => setSelected([...toggleAll(people, picked)])} accessibilityRole="checkbox" accessibilityState={{ checked: everyone }} hitSlop={8}>
              <Row gap={6}>
                <Ionicons name={everyone ? 'checkbox' : 'square-outline'} size={22} color={everyone ? BRAND.purple : t.colors.textMuted} />
                <Txt size="sm" weight="700">{everyone ? pp('pp.clearAll') : pp('pp.selectAll', { n: people.length })}</Txt>
              </Row>
            </Pressable>
          )}
        </Row>
      </View>
      <FlatList
        data={people}
        keyExtractor={(c) => c.userId}
        contentContainerStyle={{ paddingHorizontal: t.spacing.lg }}
        renderItem={({ item }) => {
          const on = selected.includes(item.userId)
          return (
            <Pressable onPress={() => toggle(item.userId)}>
              <Row style={{ paddingVertical: 10 }}>
                <PeerAvatar name={item.alias || item.displayName || '?'} id={item.userId} size={44} />
                <Txt weight="600" style={{ flex: 1 }} numberOfLines={1}>{item.alias || item.displayName || tr('common.unknown')}</Txt>
                <Ionicons name={on ? 'checkbox' : 'square-outline'} size={24} color={on ? BRAND.purple : t.colors.textFaint} />
              </Row>
            </Pressable>
          )
        }}
        ListEmptyComponent={<Empty icon="people-outline" title={tr('newGroup.empty.title')} message={tr('newGroup.empty.hint')} />}
      />
      <View style={{ padding: t.spacing.lg }}>
        <Button title={`${tr('newGroup.create')}${selected.length ? ` · ${selected.length}` : ''}`} variant="gradient" onPress={create} loading={busy} disabled={name.trim().length < 1} />
      </View>
    </Screen>
  )
}
