import { View } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useAuthStore } from '../../core/auth/authStore'
import type { ChatMessage } from '../chat/messageStore'
import { useQGroupT } from '../../core/i18n/extra/qa1109Group'
import { membershipText, changeText } from './groupModel'
import { useR5T } from '../../core/i18n/extra/r1205'
import { membershipEntryOf } from './membershipEvents'

/**
 * The centred grey pill for a membership line ("Ravi added Sita", "Sita left"), drawn like SystemLine.
 * `msg` is a row from useMembershipMessages(); `nameOf` is the chat screen's own user-name resolver.
 */
export function MembershipLine({ msg, nameOf, bg, color }: { msg: ChatMessage; nameOf: (userId: string) => string; bg?: string; color?: string }) {
  const t = useTheme()
  const q = useQGroupT()
  const r5 = useR5T()
  const myId = useAuthStore((s) => s.userId)
  const e = membershipEntryOf(msg)
  if (!e) return null
  const r = membershipText(e, myId)
  // 5 Dec: "Bala changed the group name to “Frnds”", photo, description, who can send / add.
  const ch = e.kind === 'changed' && e.change ? changeText(e.change, e.actorId, myId) : null
  const text = ch
    ? r5(ch.key, { actor: e.actorId ? nameOf(e.actorId) : '', name: ch.value })
    : q(r.key, { actor: r.actor ? nameOf(r.actor) : '', subject: r.subject ? nameOf(r.subject) : '' })
  const icon = ch ? (e.change?.field === 'photo' ? 'image-outline' : e.change?.field === 'name' || e.change?.field === 'description' ? 'create-outline' : 'settings-outline')
    : e.kind === 'joined' ? 'person-add-outline' : r.key === 'qgroup.ev.left' || r.key === 'qgroup.ev.youLeft' ? 'exit-outline' : 'person-remove-outline'
  return (
    <View accessibilityRole="text" style={{ alignSelf: 'center', maxWidth: '90%', flexDirection: 'row', alignItems: 'center', gap: 6, marginVertical: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12, backgroundColor: bg ?? t.colors.surfaceAlt }}>
      <Ionicons name={icon} size={13} color={color ?? t.colors.textMuted} />
      <Txt size="xs" weight="600" color={color ?? t.colors.textMuted} style={{ flexShrink: 1, textAlign: 'center' }}>{text}</Txt>
    </View>
  )
}
