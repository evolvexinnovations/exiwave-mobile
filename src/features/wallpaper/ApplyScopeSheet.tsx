import { View, Modal, Pressable } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ionicons } from '@expo/vector-icons'
import { useQuery } from '@tanstack/react-query'
import { Txt } from '../../ui/components'
import { useTheme, FEATURE } from '../../ui/theme'
import { useRsetT } from '../../core/i18n/extra/r1116Settings'
import { useContacts } from '../../hooks/useMe'
import { groupsApi } from '../../modules/groups'
import { usersApi } from '../../modules/users'
import type { ApplyScope } from './wallpaperFrame'
import { useLkT } from '../../core/i18n/extra/look1221'

/** The name of a conversation from its key ("direct:<userId>" / "group:<groupId>"), as the chat header shows it. */
export function useChatTitle(convKey: string | null, given?: string | null): string | null {
  const [kind, id] = convKey ? [convKey.slice(0, convKey.indexOf(':')), convKey.slice(convKey.indexOf(':') + 1)] : ['', '']
  const { byId, nameOf } = useContacts()
  const group = useQuery({ queryKey: ['group', id], queryFn: () => groupsApi.get(id), enabled: !given && kind === 'group' && !!id, staleTime: 10 * 60_000 })
  const known = kind === 'direct' && !!byId.get(id)
  const profile = useQuery({ queryKey: ['profile', id], queryFn: () => usersApi.profile(id), enabled: !given && kind === 'direct' && !!id && !known, staleTime: 10 * 60_000 })
  if (given) return given
  if (!convKey) return null
  if (kind === 'group') return group.data?.name || null
  if (kind === 'direct') {
    const n = nameOf(id)
    if (n && n !== 'Unknown') return n
    return profile.data?.displayName || profile.data?.phoneNumber || null
  }
  return null
}

/**
 * TC-312: where an Apply goes, chosen BEFORE anything changes (WhatsApp): All chats, or This chat only (<name>) —
 * plus, when other chats have their own wallpaper, "All chats, replacing their own wallpapers". Used inline in the
 * full-screen preview (no second window over the first: on Android a sheet opened while the preview was closing
 * did not appear, so Set wallpaper looked like it applied straight away) and as a sheet for the picker's Apply.
 */
export function ScopeOptions({ chatName, othersWithOwn, share, onPick, onCancel }: { chatName: string | null; othersWithOwn: number; share?: boolean; onPick: (s: ApplyScope) => void; onCancel: () => void }) {
  const t = useTheme()
  const rs = useRsetT()
  const lk = useLkT()
  const option = (scope: ApplyScope, icon: keyof typeof Ionicons.glyphMap, title: string, hint: string) => (
    <Pressable key={scope} onPress={() => onPick(scope)} accessibilityRole="button" accessibilityLabel={title} accessibilityHint={hint}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 14, backgroundColor: t.colors.surfaceAlt }, pressed && { opacity: 0.75 }]}>
      <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: FEATURE.chats, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={20} color="#fff" />
      </View>
      <View style={{ flex: 1 }}>
        <Txt weight="700" numberOfLines={2}>{title}</Txt>
        <Txt size="sm" muted>{hint}</Txt>
      </View>
    </Pressable>
  )
  return (
    <View style={{ gap: 12 }}>
      <Txt weight="800" size="lg" accessibilityRole="header">{rs('rset.wp.applyTitle')}</Txt>
      {option('all', 'chatbubbles', rs('rset.wp.allChats'), rs('rset.wp.allChatsHint'))}
      {option('chat', 'chatbubble-ellipses', rs('rset.wp.thisChat', { name: chatName || rs('rset.wp.thisChatName') }), rs('rset.wp.thisChatHint'))}
      {/* 21 Dec (tester row 18): one-to-one chats — the other person gets the same wallpaper for this chat. */}
      {share && option('both', 'people', lk('lk.wp.both', { name: chatName || rs('rset.wp.thisChatName') }), lk('lk.wp.bothHint', { name: chatName || rs('rset.wp.thisChatName') }))}
      {othersWithOwn > 0 && option('everywhere', 'layers', rs('rset.wp.everywhere'), rs('rset.wp.everywhereHint', { n: othersWithOwn }))}
      <Pressable onPress={onCancel} accessibilityRole="button" style={{ alignSelf: 'center', paddingVertical: 10, paddingHorizontal: 20 }}>
        <Txt weight="700" muted>{rs('rset.wp.cancel')}</Txt>
      </Pressable>
    </View>
  )
}

/** The scope choice as a bottom sheet (the picker's Apply button, when no preview is open). */
export function ApplyScopeSheet({ visible, chatName, othersWithOwn = 0, share, onPick, onCancel }: { visible: boolean; chatName: string | null; othersWithOwn?: number; share?: boolean; onPick: (s: ApplyScope) => void; onCancel: () => void }) {
  const t = useTheme()
  const insets = useSafeAreaInsets()
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <Pressable onPress={onCancel} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: t.colors.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, paddingBottom: insets.bottom + 18 }}>
          <ScopeOptions chatName={chatName} othersWithOwn={othersWithOwn} share={share} onPick={onPick} onCancel={onCancel} />
        </Pressable>
      </Pressable>
    </Modal>
  )
}
