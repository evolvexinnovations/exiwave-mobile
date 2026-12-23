import { useState } from 'react'
import { optionsAlert } from '../ui/OptionsAlert'
import { View, FlatList, Pressable, Alert } from 'react-native'
import { Modal } from '../ui/SheetModal'
import { useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Header, Button, Empty, Loader, Field, IconButton, Divider } from '../ui/components'
import { useTheme, FEATURE } from '../ui/theme'
import { contactsApi } from '../modules/contacts'
import { useContacts } from '../hooks/useMe'
import type { ContactView } from '../modules/types'
import { errorMessage } from '../shared/errors'
import { useT } from '../core/i18n'
import { PeerAvatar } from '../ui/PhotoAvatar'
import { queryClient } from '../core/query'
import { usersApi } from '../modules/users'
import { saveContactEverywhere } from '../features/contacts/addContact'
import { showSaveOutcome } from '../features/contacts/saveOutcomeAlert'
import { rConNow } from '../core/i18n/extra/r1123Contacts'

export default function Contacts() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const qc = useQueryClient()
  const { contacts, isLoading } = useContacts()
  const [renaming, setRenaming] = useState<ContactView | null>(null)
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['contacts'] }); void qc.invalidateQueries({ queryKey: ['blocks'] }) }
  // 12 Dec (owner): only people *I* blocked are marked (contact.blocked is true in either direction - showing it
  // would tell someone that a contact blocked them).
  const myBlocks = useQuery({ queryKey: ['blocks'], queryFn: async () => (await contactsApi.blocks(0, 200)).items, staleTime: 30_000 })
  const iBlocked = (userId: string) => !!myBlocks.data?.some((b) => b.userId === userId)
  // Add by phone number: name + number, saved in ExiWave AND the phone's contacts (rows 43–44, 121–125).
  const addNew = () => router.push({ pathname: '/contact/save', params: { mode: 'new' } })

  return (
    <Screen>
      <Header title={tr('contacts.title')} onBack={() => router.back()} right={<IconButton name="person-add" color={FEATURE.chats} onPress={addNew} label={tr('contacts.addByPhone')} />} />
      {isLoading ? <Loader /> : (
        <FlatList
          data={contacts}
          keyExtractor={(c) => c.userId}
          ListHeaderComponent={
            <View>
              <Pressable onPress={() => router.push('/find-contacts')} style={{ paddingHorizontal: t.spacing.lg }}>
                <Row style={{ paddingVertical: t.spacing.md }}>
                  <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: FEATURE.chats, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="people" size={22} color="#fff" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Txt weight="700" color={FEATURE.chats}>{tr('newChat.findFromPhone')}</Txt>
                    <Txt size="sm" muted>{tr('contacts.findHint')}</Txt>
                  </View>
                  <Ionicons name="chevron-forward" size={20} color={t.colors.textFaint} />
                </Row>
              </Pressable>
              <Pressable onPress={addNew} accessibilityRole="button" style={{ paddingHorizontal: t.spacing.lg }}>
                <Row style={{ paddingVertical: t.spacing.md }}>
                  <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: FEATURE.circles, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="add" size={24} color="#fff" />
                  </View>
                  <Txt weight="700" color={FEATURE.circles}>{tr('contacts.addByPhone')}</Txt>
                </Row>
              </Pressable>
              <Divider />
              <Txt muted weight="600" size="sm" style={{ paddingHorizontal: t.spacing.lg, paddingVertical: t.spacing.md }}>
                {contacts.length ? `${tr('contacts.my')} · ${contacts.length}` : tr('contacts.my')}
              </Txt>
            </View>
          }
          renderItem={({ item }) => (
            <Pressable onPress={() => router.push({ pathname: '/chat/[id]', params: { id: item.userId, kind: 'direct' } })} style={{ paddingHorizontal: t.spacing.lg }}>
              <Row style={{ paddingVertical: 10 }}>
                <PeerAvatar name={item.alias || item.displayName} id={item.userId} size={48} />
                <View style={{ flex: 1 }}>
                  <Txt weight="600">{item.alias || item.displayName || tr('common.exiUser')}{iBlocked(item.userId) ? '  🚫' : ''}</Txt>
                  {!!item.about && <Txt size="sm" muted numberOfLines={1}>{item.about}</Txt>}
                </View>
                <IconButton name="ellipsis-horizontal" color={t.colors.textFaint} onPress={() => openMenu(item, iBlocked(item.userId), setRenaming, refresh, tr)} />
              </Row>
            </Pressable>
          )}
          ListEmptyComponent={<View style={{ height: 360 }}><Empty icon="people-outline" title={tr('newChat.empty.title')} message={tr('contacts.empty.hint')} action={<Button title={tr('newChat.findFromPhone')} variant="gradient" style={{ marginTop: 12, paddingHorizontal: 24 }} onPress={() => router.push('/find-contacts')} />} /></View>}
        />
      )}
      <RenameModal contact={renaming} onClose={() => setRenaming(null)} onSaved={() => { setRenaming(null); refresh() }} />
    </Screen>
  )
}

function openMenu(contact: ContactView, blockedByMe: boolean, setRenaming: (c: ContactView) => void, refresh: () => void, tr: ReturnType<typeof useT>) {
  const name = contact.alias || contact.displayName || tr('contacts.thisContact')
  optionsAlert(name, undefined, [
    { text: tr('common.cancel'), style: 'cancel' },
    { text: tr('contact.editName'), onPress: () => setRenaming(contact) },
    blockedByMe
      ? { text: tr('common.unblock'), onPress: async () => { await contactsApi.unblock(contact.userId); refresh() } }
      : { text: tr('common.block'), style: 'destructive', onPress: async () => { await contactsApi.block(contact.userId); refresh() } },
    { text: tr('contact.remove'), style: 'destructive', onPress: async () => { await contactsApi.remove(contact.userId); refresh() } }
  ])
}

function RenameModal({ contact, onClose, onSaved }: { contact: ContactView | null; onClose: () => void; onSaved: () => void }) {
  const t = useTheme()
  const tr = useT()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    if (!contact) return
    setBusy(true); setError(null)
    try {
      // Same name in ExiWave and in the phone's contacts (row 125): renaming also updates the phone copy.
      let phone: string | null = null
      try { phone = (await queryClient.fetchQuery({ queryKey: ['profile', contact.userId], queryFn: () => usersApi.profile(contact.userId), staleTime: 10 * 60_000 })).phoneNumber } catch { /* offline */ }
      if (phone) {
        const o = await saveContactEverywhere({ name, phone, userId: contact.userId })
        if (o.exi === 'failed') throw new Error(rConNow('rcon.out.exiFailed').replace('{name}', name.trim()))
        onSaved()
        showSaveOutcome(o)
      } else { await contactsApi.add(contact.userId, name.trim()); onSaved() }
    }
    catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }

  return (
    <Modal visible={!!contact} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} onShow={() => { setName(contact?.alias || contact?.displayName || ''); setError(null) }}>
      <Screen padded>
        <Row style={{ paddingVertical: t.spacing.md }}>
          <Txt size="xl" weight="800" style={{ flex: 1 }}>{tr('contact.editName')}</Txt>
          <IconButton name="close" onPress={onClose} />
        </Row>
        <View style={{ gap: t.spacing.md, marginTop: t.spacing.sm }}>
          <Txt muted>{tr('contact.nameHint')}</Txt>
          <Field label={tr('common.name')} value={name} onChangeText={setName} maxLength={80} autoFocus placeholder={contact?.displayName || tr('common.name')} />
          {error && <Txt color={t.colors.danger} size="sm">{error}</Txt>}
          <Button title={tr('common.save')} variant="gradient" onPress={save} loading={busy} disabled={name.trim().length < 1} />
        </View>
      </Screen>
    </Modal>
  )
}
