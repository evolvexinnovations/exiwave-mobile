import { useRef, useState } from 'react'
import { optionsAlert } from '../../ui/OptionsAlert'
import { View, FlatList, Pressable, Alert, Modal } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Header, Field, IconButton, Loader, Button } from '../../ui/components'
import { useAuthStore } from '../../core/auth/authStore'
import { useTheme, FEATURE } from '../../ui/theme'
import { listsApi } from '../../modules/lists'
import { useT } from '../../core/i18n'
import { useKeyboardInset } from '../../ui/keyboard'
import { errorMessage } from '../../shared/errors'

export default function ListDetail() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const qc = useQueryClient()
  const { id } = useLocalSearchParams<{ id: string }>()
  const [text, setText] = useState('')
  // Android 15 edge-to-edge: keep "Add an item" above the keyboard (phone, 1 Dec: it was hidden behind it).
  const kbRef = useRef<View>(null)
  const kb = useKeyboardInset(kbRef)
  const myId = useAuthStore((st) => st.userId)
  const [renaming, setRenaming] = useState<string | null>(null)
  const q = useQuery({ queryKey: ['lists', id], queryFn: () => listsApi.get(id!) })
  const invalidate = () => { qc.invalidateQueries({ queryKey: ['lists', id] }); qc.invalidateQueries({ queryKey: ['lists'] }) }

  // A failed change says so instead of silently doing nothing.
  const failed = (e: unknown) => Alert.alert(tr('common.error'), errorMessage(e, tr('common.tryAgainLater')))
  async function add() {
    if (!text.trim()) return
    try { await listsApi.addItem(id!, { text: text.trim() }); setText(''); invalidate() } catch (e) { failed(e) }
  }
  async function toggle(itemId: string, completed: boolean) { try { await listsApi.updateItem(id!, itemId, { completed: !completed }); invalidate() } catch (e) { failed(e) } }
  async function remove(itemId: string) { try { await listsApi.removeItem(id!, itemId); invalidate() } catch (e) { failed(e) } }

  // Rename / delete (phone, 1 Dec: a list could be created but never renamed or removed).
  function options() {
    if (!q.data) return
    const list = q.data.list
    const owner = list.ownerId === myId
    optionsAlert(list.name, undefined, [
      ...(list.canEdit ? [{ text: tr('lists.rename'), onPress: () => setRenaming(list.name) }] : []),
      ...(owner ? [{ text: tr('lists.delete'), style: 'destructive' as const, onPress: () => {
        Alert.alert(tr('lists.delete'), tr('lists.deleteQ').replace('{name}', list.name), [
          { text: tr('common.cancel'), style: 'cancel' },
          { text: tr('common.delete'), style: 'destructive', onPress: async () => {
            try { await listsApi.remove(id!); qc.invalidateQueries({ queryKey: ['lists'] }); router.back() } catch (e) { failed(e) }
          } }
        ])
      } }] : []),
      { text: tr('common.cancel'), style: 'cancel' as const }
    ])
  }
  async function saveName() {
    const name = (renaming ?? '').trim()
    if (!name) return
    try { await listsApi.rename(id!, name); setRenaming(null); invalidate() } catch (e) { failed(e) }
  }

  if (q.isLoading || !q.data) return <Screen><Header title="" onBack={() => router.back()} /><Loader /></Screen>
  const canEdit = q.data.list.canEdit

  return (
    <Screen edges={['top', 'bottom']}>
      <Header title={q.data.list.name} subtitle={tr('lists.remaining').replace('{open}', String(q.data.list.openCount)).replace('{total}', String(q.data.list.itemCount))} onBack={() => router.back()}
        right={(q.data.list.canEdit || q.data.list.ownerId === myId) ? <IconButton name="ellipsis-vertical" size={22} color={t.colors.text} onPress={options} label={tr('lists.options')} /> : undefined} />
      <Modal visible={renaming !== null} transparent animationType="fade" onRequestClose={() => setRenaming(null)}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: 24 }}>
          <View style={{ backgroundColor: t.colors.card, borderRadius: 18, padding: 18, gap: 14 }}>
            <Txt weight="700" size="lg">{tr('lists.rename')}</Txt>
            <Field value={renaming ?? ''} onChangeText={setRenaming} autoFocus onSubmitEditing={saveName} />
            <Row gap={10} style={{ justifyContent: 'flex-end' }}>
              <Button title={tr('common.cancel')} variant="secondary" onPress={() => setRenaming(null)} />
              <Button title={tr('common.save')} onPress={saveName} />
            </Row>
          </View>
        </View>
      </Modal>
      <View ref={kbRef} onLayout={kb.onLayout} style={{ flex: 1, paddingBottom: kb.inset }}>
      <FlatList
        data={q.data.items}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(i) => i.id}
        contentContainerStyle={{ paddingHorizontal: t.spacing.lg }}
        renderItem={({ item }) => (
          <Row style={{ paddingVertical: 12, borderBottomWidth: 0.5, borderBottomColor: t.colors.border }}>
            <Pressable onPress={() => canEdit && toggle(item.id, item.completed)} hitSlop={8}>
              <Ionicons name={item.completed ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={item.completed ? FEATURE.calls : t.colors.textFaint} />
            </Pressable>
            <Txt style={{ flex: 1, textDecorationLine: item.completed ? 'line-through' : 'none' }} color={item.completed ? t.colors.textFaint : undefined}>{item.text}{item.quantity ? `  ·  ${item.quantity}` : ''}</Txt>
            {canEdit && <IconButton name="close" size={18} color={t.colors.textFaint} onPress={() => remove(item.id)} />}
          </Row>
        )}
        ListEmptyComponent={<Txt faint style={{ textAlign: 'center', paddingTop: 60 }}>{tr('lists.noItems')}</Txt>}
      />
      {canEdit && (
        <Row style={{ padding: t.spacing.md, gap: 8, borderTopWidth: 0.5, borderTopColor: t.colors.border }}>
          <View style={{ flex: 1 }}><Field value={text} onChangeText={setText} placeholder={tr('lists.addItem')} onSubmitEditing={add} /></View>
          <IconButton name="add-circle" size={40} color={FEATURE.calls} onPress={add} />
        </Row>
      )}
      </View>
    </Screen>
  )
}
