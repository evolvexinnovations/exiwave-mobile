import { useState } from 'react'
import { View, Pressable, Alert, Modal } from 'react-native'
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useQueryClient } from '@tanstack/react-query'
import { Txt, Row } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useT } from '../../core/i18n'
import { useUiT } from '../../core/i18n/extra/ui'
import { useParT } from '../../core/i18n/extra/parity'
import { useR5T } from '../../core/i18n/extra/r1205'
import { errorMessage } from '../../shared/errors'
import { useChatPrefs, MAX_PINS } from '../chat/chatPrefs'
import { useChatExtras } from '../chat/chatExtras'
import { useMessageStore } from '../chat/messageStore'
import { leaveGroup } from '../groups/leaveGroup'
import { contactsApi } from '../../modules/contacts'
import { muteHours, type MuteOptionId } from '../groups/groupModel'
import { MuteDurationSheet } from '../groups/MuteDurationSheet'
import { pinPlan, mutePlan, archivePlan, blockable, selectMenuItems, type SelectMenuItem } from './chatSelectModel'

/**
 * The top bar while chats are selected (replaces the ExiWave header): ← · N · Pin · Delete · Mute · Archive · ⋮ (Mark read, Favourite, Block,
 * and with one chat the full menu). Every action applies to all selected chats, then the selection ends.
 */
export function ChatSelectBar({ selected, myId, onDone, onMoreForOne }: { selected: string[]; myId: string | null; onDone: () => void; onMoreForOne: (key: string) => void }) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  const tr = useT()
  const u = useUiT()
  const par = useParT()
  const r5 = useR5T()
  const qc = useQueryClient()
  const prefs = useChatPrefs()
  const extras = useChatExtras()
  const [muting, setMuting] = useState(false)
  const n = selected.length
  const [openedAt] = useState(() => Date.now())
  const isMuted = (k: string) => { const u2 = prefs.mutedUntil[k]; return u2 === -1 || (typeof u2 === 'number' && u2 > openedAt) }

  const pin = () => {
    const p = pinPlan(selected, prefs.pinned, MAX_PINS)
    for (const k of p.keys) prefs.togglePin(k)
    if (p.overLimit) Alert.alert(u('ui.pinLimit'))
    onDone()
  }
  const mute = () => {
    if (mutePlan(selected, isMuted) === 'unmute') { for (const k of selected) prefs.unmute(k); onDone(); return }
    setMuting(true)
  }
  const archive = () => {
    const plan = archivePlan(selected, extras.archived)
    for (const k of selected) if (extras.archived.includes(k) === (plan === 'unarchive')) extras.toggleArchive(k)
    onDone()
  }
  const remove = () => {
    const groups = selected.filter((k) => k.startsWith('group:')).length
    Alert.alert(r5('r5.sel.deleteTitle', { n }), groups > 0 ? r5('r5.sel.deleteGroups', { g: groups }) : u('ui.deleteChatHint'), [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: u('ui.deleteChat'), style: 'destructive', onPress: async () => {
        const store = useMessageStore.getState()
        let failed = 0
        for (const k of selected) {
          try {
            if (k.startsWith('group:')) await leaveGroup(k.slice(6))
            await store.clearConversation(k)
            useChatPrefs.getState().forget(k)
            useChatExtras.getState().forget(k)
          } catch { failed++ }
        }
        if (failed) Alert.alert(tr('chat.failed'), r5('r5.sel.someFailed', { n: failed }))
        onDone()
      } },
    ])
  }
  // ⋮ opens the app's own small menu (it was a plain system dialog with all-caps buttons — seen on the phone, 6 Dec).
  const [menuOpen, setMenuOpen] = useState(false)
  const ids = blockable(selected, myId)
  const markRead = () => { const store = useMessageStore.getState(); for (const k of selected) { store.markRead(k); useChatExtras.getState().clearUnreadMark(k) } onDone() }
  const favourite = () => { const p = useChatPrefs.getState(); for (const k of selected) if (!p.favorites.includes(k)) p.toggleFavorite(k); onDone() }
  const block = () => {
    Alert.alert(r5('r5.sel.block', { n: ids.length }) + '?', tr('chat.blockHint'), [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: tr('chat.menu.block'), style: 'destructive', onPress: async () => {
        let failed = 0
        for (const id of ids) { try { await contactsApi.block(id) } catch (e) { failed++; if (ids.length === 1) Alert.alert(tr('chat.failed'), errorMessage(e)) } }
        void qc.invalidateQueries({ queryKey: ['contacts'] })
        if (failed && ids.length > 1) Alert.alert(tr('chat.failed'), r5('r5.sel.someFailed', { n: failed }))
        onDone()
      } },
    ])
  }
  const menu = selectMenuItems({ count: n, blockable: ids.length })
  const run = (id: SelectMenuItem) => {
    setMenuOpen(false)
    if (id === 'read') markRead()
    else if (id === 'favourite') favourite()
    else if (id === 'block') block()
    else onMoreForOne(selected[0])
  }
  const menuLabel = (id: SelectMenuItem) => id === 'read' ? u('ui.markRead') : id === 'favourite' ? tr('chat.menu.favorite') : id === 'block' ? r5('r5.sel.block', { n: ids.length }) : r5('r5.sel.moreOne')
  const MENU_ICON: Record<SelectMenuItem, keyof typeof Ionicons.glyphMap> = { read: 'checkmark-done-outline', favourite: 'heart-outline', block: 'ban-outline', more: 'ellipsis-horizontal-circle-outline' }

  const allPinned = selected.every((k) => prefs.pinned.includes(k))
  const allMuted = selected.every(isMuted)
  const allArchived = selected.every((k) => extras.archived.includes(k))
  // 11 Dec (owner reference image): the selection bar takes the place of the ExiWave header - one row:
  // back arrow, the count, then Pin · Delete · Mute · Archive · ⋮ as plain icons (names are read out by
  // TalkBack and shown on long-press). Search and the filter chips stay where they are underneath.
  const [hint, setHint] = useState<string | null>(null)
  const icon = (name: keyof typeof MaterialCommunityIcons.glyphMap, label: string, onPress: () => void) => (
    <Pressable onPress={onPress} onLongPress={() => { setHint(label); setTimeout(() => setHint(null), 1500) }} hitSlop={6} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <MaterialCommunityIcons name={name} size={25} color={t.colors.text} />
    </Pressable>
  )
  return (
    <View accessibilityLiveRegion="polite">
      <Row style={{ alignItems: 'center', paddingLeft: 8, paddingRight: 4, height: 60, gap: 2 }}>
        <Pressable onPress={onDone} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr('common.cancel')}
          style={({ pressed }) => [{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
          <Ionicons name="arrow-back" size={25} color={t.colors.text} />
        </Pressable>
        <View style={{ flex: 1, marginLeft: 14 }} accessible accessibilityLabel={r5('r5.sel.count', { n })}><Txt weight="700" style={{ fontSize: 22 }}>{n}</Txt></View>
        {icon(allPinned ? 'pin-off-outline' : 'pin-outline', tr(allPinned ? 'chat.menu.unpin' : 'chat.menu.pin'), pin)}
        {icon('trash-can-outline', u('ui.deleteChat'), remove)}
        {icon(allMuted ? 'bell-outline' : 'bell-off-outline', tr(allMuted ? 'chat.menu.unmute' : 'chat.menu.mute'), mute)}
        {icon(allArchived ? 'archive-arrow-up-outline' : 'archive-arrow-down-outline', par(allArchived ? 'par.unarchive' : 'par.archive'), archive)}
        <Pressable onPress={() => setMenuOpen(true)} hitSlop={6} accessibilityRole="button" accessibilityLabel={r5('r5.sel.more')}
          style={({ pressed }) => [{ width: 40, height: 46, borderRadius: 20, alignItems: 'center', justifyContent: 'center' }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
          <Ionicons name="ellipsis-vertical" size={22} color={t.colors.text} />
        </Pressable>
      </Row>
      {hint && (
        <View pointerEvents="none" style={{ position: 'absolute', top: 58, right: 16, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border, zIndex: 5 }}>
          <Txt size="sm" weight="600">{hint}</Txt>
        </View>
      )}
      <Modal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
        <Pressable style={{ flex: 1 }} onPress={() => setMenuOpen(false)} accessibilityLabel={tr('common.cancel')}>
          <View style={{ position: 'absolute', top: insets.top + 56, right: 10, minWidth: 230, borderRadius: 14, paddingVertical: 6, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border, elevation: 8, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 12 }}>
            {menu.map((id) => (
              <Pressable key={id} onPress={() => run(id)} accessibilityRole="menuitem" accessibilityLabel={menuLabel(id)}
                style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 13 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
                <Ionicons name={MENU_ICON[id]} size={20} color={id === 'block' ? t.colors.danger : t.colors.textMuted} />
                <Txt weight="600" color={id === 'block' ? t.colors.danger : t.colors.text}>{menuLabel(id)}</Txt>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
      {muting && (
        <MuteDurationSheet chatKey={selected[0]} visible onClose={() => setMuting(false)}
          onMuted={(id: MuteOptionId) => { for (const k of selected.slice(1)) useChatPrefs.getState().mute(k, muteHours(id)); setMuting(false); onDone() }} />
      )}
    </View>
  )
}
