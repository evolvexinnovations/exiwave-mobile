import { View, Pressable } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row, Button } from '../../ui/components'
import { PeerAvatar } from '../../ui/PhotoAvatar'
import { useTheme, FEATURE } from '../../ui/theme'
import { useRConT } from '../../core/i18n/extra/r1123Contacts'
import { useCommonGroups } from './commonGroups'
import { useR5T } from '../../core/i18n/extra/r1205'
import { countryOfE164, flagOf } from '../../shared/countries'

/**
 * The card a chat shows when a number you never saved messages you (row 72, 23 Nov), WhatsApp-style:
 * their photo and number, "Groups in common: Evolve X Innovations" — or "No common groups" — a short
 * safety note, and the actions Continue to chat (primary), Add to Contacts and Block.
 * Render it at the top of the message list while the sender is unknown and you haven't replied yet.
 */
export function UnknownSenderCard({ userId, number, onContinue, onAdd, onBlock, onSafety }: {
  userId: string
  /** Their phone number as shown in the header (falls back to nothing). */
  number?: string | null
  onContinue: () => void
  onAdd?: () => void
  onBlock?: () => void
  /** 5 Dec: "Safety tools" (restrict what they can do, report, block). */
  onSafety?: () => void
}) {
  const t = useTheme()
  const rc = useRConT()
  const r5 = useR5T()
  const { groups } = useCommonGroups(userId)
  const country = number ? countryOfE164(number) : undefined
  // 5 Dec (owner mockup): number + "Unknown Sender" badge, "Phone number from India", common groups as chips
  // (or "No common groups"), Safety tools, then Block · Add to Contacts · Continue to chat in one row; ✕ = continue.
  return (
    <View style={{ marginHorizontal: t.spacing.lg, marginVertical: t.spacing.md, padding: t.spacing.lg, borderRadius: 24, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border, gap: 12, maxWidth: 560, alignSelf: 'center', width: '94%', shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 3 }}>
      <Pressable onPress={onContinue} hitSlop={10} accessibilityRole="button" accessibilityLabel={rc('rcon.card.continue')} style={{ position: 'absolute', right: 12, top: 12, zIndex: 1, padding: 4 }}>
        <Ionicons name="close" size={22} color={t.colors.textMuted} />
      </Pressable>
      <Row gap={14} style={{ paddingRight: 28 }}>
        <View style={{ borderRadius: 40, borderWidth: 2, borderColor: t.colors.primary, padding: 2 }}>
          <PeerAvatar name={number || '?'} id={userId} size={64} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
          {!!number && <Txt size="lg" weight="800" selectable numberOfLines={1}>{number}</Txt>}
          <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 14, backgroundColor: t.colors.accentSoft }}>
            <Ionicons name="help-circle" size={16} color={t.colors.primary} />
            <Txt size="sm" weight="700" color={t.colors.primary}>{r5('r5.us.badge')}</Txt>
          </View>
        </View>
      </Row>
      {!!country && (
        <Row gap={10}>
          <Txt style={{ width: 24, textAlign: 'center' }}>{flagOf(country.iso)}</Txt>
          <Txt size="sm" style={{ flex: 1 }}>{r5('r5.us.from', { country: country.name })}</Txt>
        </Row>
      )}
      <Row gap={10} style={{ alignItems: 'flex-start' }}>
        <Ionicons name="people-outline" size={20} color={t.colors.primary} style={{ width: 24, textAlign: 'center' }} />
        {groups === null ? <Txt size="sm" muted>…</Txt>
          : groups.length === 0 ? <Txt size="sm" style={{ flex: 1 }}>{rc('rcon.info.noCommon')}</Txt>
          : <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
              <Txt size="sm">{rc('rcon.card.common')}</Txt>
              {groups.slice(0, 3).map((g) => (
                <View key={g.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 14, backgroundColor: t.colors.accentSoft }}>
                  <Ionicons name="people" size={13} color={t.colors.primary} />
                  <Txt size="sm" weight="700" color={t.colors.primary} numberOfLines={1}>{g.name}</Txt>
                </View>
              ))}
              {groups.length > 3 && <Txt size="sm" muted>{rc('rcon.info.more').replace('{n}', String(groups.length - 3))}</Txt>}
            </View>}
      </Row>
      {onSafety && (
        <Pressable onPress={onSafety} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 10 }, pressed && { opacity: 0.6 }]}>
          <Ionicons name="shield-half-outline" size={20} color={t.colors.primary} style={{ width: 24, textAlign: 'center' }} />
          <Txt weight="700" style={{ flex: 1 }}>{r5('r5.us.safety')}</Txt>
          <Ionicons name="chevron-forward" size={18} color={t.colors.textMuted} />
        </Pressable>
      )}
      <Txt size="xs" faint>{rc('rcon.card.safety')}</Txt>
      <Row gap={8} style={{ flexWrap: 'wrap' }}>
        {onBlock && <Button title={rc('rcon.card.block')} variant="secondary" color={t.colors.danger} style={{ flexGrow: 1 }} onPress={onBlock} />}
        {onAdd && <Button title={rc('rcon.card.add')} variant="secondary" color={FEATURE.chats} style={{ flexGrow: 1 }} onPress={onAdd} />}
        <Button title={rc('rcon.card.continue')} variant="gradient" style={{ flexGrow: 2 }} onPress={onContinue} />
      </Row>
    </View>
  )
}
