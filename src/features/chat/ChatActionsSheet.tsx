import { BroomIcon } from '../../ui/BroomIcon'
import { useState } from 'react'
import { optionsAlert } from '../../ui/OptionsAlert'
import { leaveGroup } from '../groups/leaveGroup'
import { Alert, Modal, Pressable, View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useT } from '../../core/i18n'
import { useUiT } from '../../core/i18n/extra/ui'
import { errorMessage } from '../../shared/errors'
import { useMessageStore, type Conversation } from './messageStore'
import { useChatPrefs, useIsMuted, MAX_PINS } from './chatPrefs'
import { useChatExtras } from './chatExtras'
import { useParT } from '../../core/i18n/extra/parity'
import { MuteDurationSheet } from '../groups/MuteDurationSheet'
import { findCommunityForGroup, leaveCommunity } from '../groups/communityLeave'
import { useQGroupT } from '../../core/i18n/extra/qa1109Group'

/**
 * WhatsApp-style long-press menu for a chat in the list: pin, mark read, mute, favourite, clear, delete
 * (groups: exit + delete). A normal tap still opens the chat; this sheet only appears on long press.
 */
export function ChatActionsSheet({ conv, title, onClose }: { conv: Conversation | null; title: string; onClose: () => void }) {
  const t = useTheme()
  const tr = useT()
  const u = useUiT()
  const prefs = useChatPrefs()
  const clearConversation = useMessageStore((s) => s.clearConversation)
  const markRead = useMessageStore((s) => s.markRead)
  const mutedNow = useIsMuted(conv?.key ?? '')
  const extras = useChatExtras()
  const par = useParT()
  const q = useQGroupT()
  const [muting, setMuting] = useState(false)
  if (!conv) return null
  const key = conv.key
  const isGroup = conv.kind === 'group'
  const pinned = prefs.pinned.includes(key)
  const fav = prefs.favorites.includes(key)
  const muted = mutedNow

  const run = (fn: () => void) => () => { onClose(); fn() }
  const pin = () => {
    if (!pinned && prefs.pinned.length >= MAX_PINS) { Alert.alert(u('ui.pinLimit')); return }
    prefs.togglePin(key)
  }
  // WhatsApp's one-row 8 hours · 1 week · Always picker (features/groups/MuteDurationSheet). The menu hides
  // while it's open and the whole sheet closes when it does.
  const mute = () => {
    if (muted) { prefs.unmute(key); onClose(); return }
    setMuting(true)
  }
  const clear = () => Alert.alert(`${tr('chat.menu.clear')}?`, tr('chat.clearHint'), [
    { text: tr('common.cancel'), style: 'cancel' },
    { text: tr('chat.menu.clear'), style: 'destructive', onPress: () => { void clearConversation(key) } }
  ])
  // A community's chat is its announcement group, which the server won't let you leave on its own
  // ("Leave the community to stop getting its announcements…"): exit the community instead.
  const exitCommunity = async (): Promise<boolean> => {
    const community = await findCommunityForGroup(conv.peerId)
    if (!community) return false
    Alert.alert(q('qgroup.comm.exitTitle'), q('qgroup.comm.exitBody', { name: community.name }), [
      { text: q('qgroup.cancel'), style: 'cancel' },
      { text: q('qgroup.comm.exit'), style: 'destructive', onPress: () => {
        leaveCommunity(community).catch((e) => Alert.alert(q('qgroup.comm.exitFailed'), errorMessage(e)))
      } }
    ], { cancelable: true })
    return true
  }
  const remove = async () => { if (isGroup && await exitCommunity()) return; removeChat() }
  const removeChat = () => Alert.alert(`${u('ui.deleteChat')}?`, isGroup ? u('ui.deleteGroupHint') : u('ui.deleteChatHint'), [
    { text: tr('common.cancel'), style: 'cancel' },
    {
      text: isGroup ? u('ui.exitAndDelete') : u('ui.deleteChat'), style: 'destructive', onPress: async () => {
        try {
          if (isGroup) await leaveGroup(conv.peerId) // shared leave (TC-97): one request, already-left counts as left
          await clearConversation(key)
          prefs.forget(key)
          extras.forget(key)
        } catch (e) { Alert.alert(tr('chat.failed'), errorMessage(e)) }
      }
    }
  ])

  const items: { icon: keyof typeof Ionicons.glyphMap | 'broom'; label: string; danger?: boolean; onPress: () => void }[] = [
    { icon: pinned ? 'pin' : 'pin-outline', label: tr(pinned ? 'chat.menu.unpin' : 'chat.menu.pin'), onPress: run(pin) },
    ...(conv.unread > 0 || extras.markedUnread.includes(key)
      ? [{ icon: 'checkmark-done-outline' as const, label: u('ui.markRead'), onPress: run(() => { markRead(key); extras.clearUnreadMark(key) }) }]
      : [{ icon: 'mail-unread-outline' as const, label: par('par.markUnread'), onPress: run(() => extras.markUnread(key)) }]),
    { icon: extras.archived.includes(key) ? 'arrow-up-circle-outline' : 'archive-outline', label: par(extras.archived.includes(key) ? 'par.unarchive' : 'par.archive'), onPress: run(() => extras.toggleArchive(key)) },
    { icon: muted ? 'volume-high-outline' : 'volume-mute-outline', label: tr(muted ? 'chat.menu.unmute' : 'chat.menu.mute'), onPress: mute },
    { icon: fav ? 'heart' : 'heart-outline', label: tr(fav ? 'chat.menu.unfavorite' : 'chat.menu.favorite'), onPress: run(() => prefs.toggleFavorite(key)) },
    { icon: 'list-outline', label: par('par.ls.addTo'), onPress: run(() => {
      const ls = useChatExtras.getState().lists
      if (!ls.length) { const id = useChatExtras.getState().createList(par('par.ls.default'), [key]); Alert.alert(par('par.ls.added', { name: useChatExtras.getState().lists.find((l) => l.id === id)?.name ?? '' })); return }
      optionsAlert(par('par.ls.addTo'), undefined, [
        ...ls.slice(0, 6).map((l) => ({ text: `${l.keys.includes(key) ? '✓ ' : ''}${l.name}`, onPress: () => useChatExtras.getState().toggleInList(l.id, key) })),
        { text: tr('common.cancel'), style: 'cancel' as const }
      ])
    }) },
    { icon: 'broom', label: tr('chat.menu.clear'), onPress: run(clear) }, // 28 Dec (owner's picture)
    { icon: isGroup ? 'exit-outline' : 'trash-outline', label: u('ui.deleteChat'), danger: true, onPress: run(() => { void remove() }) }
  ]

  if (muting) return <MuteDurationSheet chatKey={key} visible onClose={() => { setMuting(false); onClose() }} />
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: t.colors.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 10, paddingBottom: 28, borderWidth: 1, borderColor: t.colors.glassBorder }}>
          <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: t.colors.border, marginBottom: 10 }} />
          <Txt weight="800" size="lg" numberOfLines={1} style={{ paddingHorizontal: 20, paddingBottom: 8 }}>{title}</Txt>
          {items.map((it) => (
            <Pressable key={it.label} onPress={it.onPress} accessibilityRole="button" style={({ pressed }) => [{ paddingHorizontal: 20, paddingVertical: 14 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
              <Row gap={16}>
                {it.icon === 'broom' ? <BroomIcon size={22} color={it.danger ? t.colors.danger : t.colors.textMuted} /> : <Ionicons name={it.icon} size={22} color={it.danger ? t.colors.danger : t.colors.textMuted} />}
                <Txt weight="600" color={it.danger ? t.colors.danger : undefined}>{it.label}</Txt>
              </Row>
            </Pressable>
          ))}
        </Pressable>
      </Pressable>
    </Modal>
  )
}
