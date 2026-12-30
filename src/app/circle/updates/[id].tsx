import { useState } from 'react'
import { View, ScrollView, Pressable, Alert, ActivityIndicator } from 'react-native'
import { Modal } from '../../../ui/SheetModal'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Card, Header, Button, Field, IconButton, Empty } from '../../../ui/components'
import { useTheme, FEATURE } from '../../../ui/theme'
import { circlesApi } from '../../../modules/circles'
import { useContacts } from '../../../hooks/useMe'
import { useAuthStore } from '../../../core/auth/authStore'
import { shortTime, dateTimeLabel } from '../../../shared/time'
import type { CircleItemView } from '../../../modules/types'
import { useT, type StringKey } from '../../../core/i18n'
import { errorMessage } from '../../../shared/errors'
import { useFxhT } from '../../../core/i18n/extra/fixesHome'
import { useCmT } from '../../../core/i18n/extra/community1130'

const TYPE_ICON = { UPDATE: 'megaphone', TASK: 'checkbox', EVENT: 'calendar', ANNOUNCEMENT: 'megaphone' } as const
const TYPE_LABEL: Record<'UPDATE' | 'TASK' | 'EVENT', StringKey> = { UPDATE: 'circle.type.update', TASK: 'circle.type.task', EVENT: 'circle.type.event' }

/**
 * A community's shared updates, tasks and events (the community page before TC-247, kept as its own screen,
 * opened from About). Any member can post; tasks can be ticked off.
 */
export default function CommunityUpdates() {
  const t = useTheme()
  const tr = useT()
  const cm = useCmT()
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id: string }>()
  const { nameOf } = useContacts()
  const [compose, setCompose] = useState(false)
  const fx = useFxhT()
  const items = useQuery({ queryKey: ['circle', id, 'items'], queryFn: async () => (await circlesApi.items(id!, undefined, 0, 100)).items })
  const failed = (e: unknown) => Alert.alert(fx('fxh.actionFailed'), errorMessage(e))
  // 30 Dec (owner: "there is no delete option if i select the message"): long-press → Delete - your own items,
  // or any item if you're the circle's owner, an admin or a moderator (the server checks the same).
  const myId = useAuthStore((s) => s.userId)
  const circle = useQuery({ queryKey: ['circle', id], queryFn: () => circlesApi.get(id!), enabled: !!id })
  const staff = ['OWNER', 'ADMIN', 'MODERATOR'].includes(circle.data?.myRole ?? '')
  const canDelete = (it: CircleItemView) => it.createdBy === myId || staff
  function askDelete(it: CircleItemView) {
    Alert.alert(tr('common.delete'), `“${it.title}”`, [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: tr('common.delete'), style: 'destructive', onPress: () => void (async () => {
        try { await circlesApi.deleteItem(id!, it.id); void items.refetch() } catch (e) { failed(e) }
      })() },
    ])
  }
  async function toggleItem(itemId: string, completed: boolean) {
    try { await circlesApi.updateItem(id!, itemId, { completed }); void items.refetch() } catch (e) { failed(e) }
  }
  return (
    <Screen>
      <Header title={cm('cm.updates')} onBack={() => router.back()} right={<IconButton name="add" color={t.colors.primary} onPress={() => setCompose(true)} />} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.md }}>
        <Button title={tr('circle.postUpdate')} icon="add" color={FEATURE.circles} onPress={() => setCompose(true)} />
        {items.isLoading ? (
          <View style={{ paddingVertical: 30 }}><ActivityIndicator color={t.colors.primary} /></View>
        ) : items.isError && !items.data ? (
          <Empty icon="cloud-offline-outline" title={fx('fxh.loadFailed')} message={errorMessage(items.error, fx('fxh.loadFailedHint'))} actionTitle={fx('fxh.retry')} onAction={() => void items.refetch()} />
        ) : (items.data ?? []).length === 0 ? (
          <View style={{ height: 260 }}><Empty icon="newspaper-outline" title={tr('circle.empty.title')} message={tr('circle.empty.hint')} /></View>
        ) : (
          (items.data ?? []).map((it) => <ItemCard key={it.id} item={it} author={nameOf(it.createdBy)} onToggle={() => void toggleItem(it.id, !it.completedAt)} onLongPress={canDelete(it) ? () => askDelete(it) : undefined} />)
        )}
      </ScrollView>
      <ComposeItem visible={compose} circleId={id!} onClose={() => setCompose(false)} onDone={() => { setCompose(false); void items.refetch() }} />
    </Screen>
  )
}

function ItemCard({ item, author, onToggle, onLongPress }: { item: CircleItemView; author: string; onToggle: () => void; onLongPress?: () => void }) {
  const t = useTheme()
  return (
    <Pressable onLongPress={onLongPress} delayLongPress={300} disabled={!onLongPress} accessibilityHint={onLongPress ? 'Long-press to delete' : undefined}>
    <Card>
      <Row style={{ alignItems: 'flex-start' }}>
        <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: FEATURE.circles, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={TYPE_ICON[item.type]} size={18} color="#fff" />
        </View>
        <View style={{ flex: 1 }}>
          <Txt weight="700">{item.title}</Txt>
          {!!item.body && <Txt muted size="sm" style={{ marginTop: 2 }}>{item.body}</Txt>}
          {item.type === 'EVENT' && item.startsAt && <Txt size="sm" color={FEATURE.circles} style={{ marginTop: 4 }}>📅 {dateTimeLabel(item.startsAt)}</Txt>}
          <Txt faint size="xs" style={{ marginTop: 4 }}>{author} · {shortTime(item.createdAt)}</Txt>
        </View>
        {item.type === 'TASK' && (
          <Pressable onPress={onToggle} hitSlop={8}><Ionicons name={item.completedAt ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={item.completedAt ? FEATURE.calls : t.colors.textFaint} /></Pressable>
        )}
      </Row>
    </Card>
    </Pressable>
  )
}

function ComposeItem({ visible, circleId, onClose, onDone }: { visible: boolean; circleId: string; onClose: () => void; onDone: () => void }) {
  const t = useTheme()
  const tr = useT()
  const [type, setType] = useState<'UPDATE' | 'TASK' | 'EVENT'>('UPDATE')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  async function post() {
    setBusy(true)
    try { await circlesApi.createItem(circleId, { type, title: title.trim(), body: body.trim() || undefined }); setTitle(''); setBody(''); onDone() }
    catch (e) { Alert.alert(tr('common.notSaved'), errorMessage(e)) }
    finally { setBusy(false) }
  }
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <Screen padded>
        <Row style={{ paddingVertical: t.spacing.md }}><Txt size="xl" weight="800" style={{ flex: 1 }}>{tr('circle.newPost')}</Txt><IconButton name="close" onPress={onClose} /></Row>
        <View style={{ gap: t.spacing.md, marginTop: t.spacing.sm }}>
          <Row style={{ backgroundColor: t.colors.surface, borderRadius: t.radius.md, padding: 4 }}>
            {(['UPDATE', 'TASK', 'EVENT'] as const).map((x) => (
              <Pressable key={x} onPress={() => setType(x)} style={{ flex: 1, height: 36, borderRadius: 9, backgroundColor: type === x ? FEATURE.circles : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                <Txt size="sm" weight="700" color={type === x ? '#fff' : t.colors.textMuted}>{tr(TYPE_LABEL[x])}</Txt>
              </Pressable>
            ))}
          </Row>
          <Field label={tr('circle.titleLabel')} value={title} onChangeText={setTitle} placeholder={type === 'EVENT' ? tr('circle.ph.event') : type === 'TASK' ? tr('circle.ph.task') : tr('circle.ph.update')} autoFocus />
          <Field label={tr('circle.details')} value={body} onChangeText={setBody} placeholder={tr('circle.addDetails')} />
          <Button title={tr('circle.post')} variant="gradient" onPress={post} loading={busy} disabled={title.trim().length < 1} />
        </View>
      </Screen>
    </Modal>
  )
}

