import { useState } from 'react'
import { FlatList, Pressable, View, Alert } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Screen, Txt, Header, Row, Empty } from '../ui/components'
import { GroupAvatar } from '../ui/PhotoAvatar'
import { useTheme, BRAND } from '../ui/theme'
import { groupsApi } from '../modules/groups'
import { errorMessage } from '../shared/errors'
import { useParT } from '../core/i18n/extra/parity'
import { useSpT, type SpKey } from '../core/i18n/extra/space1223'
import { useDisplayName } from '../features/chat/names'
import { shortDate } from '../shared/time'
import type { GroupInviteView } from '../modules/types'

/**
 * Private group invites (sent when your "who can add me to groups" setting didn't allow a direct add).
 * 23 Dec (owner mockup "Group Invites"): Pending (n) / Past tabs; each invite a card with Decline and Join.
 */
export default function GroupInvites() {
  const t = useTheme()
  const par = useParT()
  const sp = useSpT()
  const router = useRouter()
  const qc = useQueryClient()
  const [tab, setTab] = useState<'pending' | 'past'>('pending')
  const q = useQuery({ queryKey: ['groupInvites'], queryFn: async () => (await groupsApi.myInvites(0, 100)).items })
  const past = useQuery({ queryKey: ['groupInvites', 'past'], queryFn: async () => (await groupsApi.pastInvites(0, 100)).items, enabled: tab === 'past' })
  async function decide(inv: GroupInviteView, accept: boolean) {
    try {
      if (accept) {
        await groupsApi.acceptInvite(inv.id)
        void qc.invalidateQueries({ queryKey: ['groups'] })
        router.replace({ pathname: '/chat/[id]', params: { id: inv.groupId, kind: 'group' } })
      } else await groupsApi.declineInvite(inv.id)
      void q.refetch()
      void qc.invalidateQueries({ queryKey: ['groupInvites', 'past'] })
    } catch (e) { Alert.alert(par('par.invites.title'), errorMessage(e)) }
  }
  const pending = q.data ?? []
  const data = tab === 'pending' ? pending : (past.data ?? [])
  return (
    <Screen>
      <Header title={sp('sp.gr.invites')} onBack={() => router.back()} />
      <View style={{ flexDirection: 'row', marginHorizontal: t.spacing.lg, marginBottom: 12, borderRadius: 14, borderWidth: 1, borderColor: t.colors.glassBorder, overflow: 'hidden' }}>
        {(['pending', 'past'] as const).map((k) => {
          const on = tab === k
          return (
            <Pressable key={k} onPress={() => setTab(k)} accessibilityRole="tab" accessibilityState={{ selected: on }}
              style={{ flex: 1, height: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? BRAND.violet : 'transparent' }}>
              <Txt weight="800" color={on ? '#fff' : t.colors.text}>{k === 'pending' ? sp('sp.gr.pending', { n: pending.length }) : sp('sp.gr.past')}</Txt>
            </Pressable>
          )
        })}
      </View>
      <FlatList
        data={data}
        keyExtractor={(i) => i.id}
        contentContainerStyle={data.length === 0 ? { flex: 1 } : { paddingHorizontal: t.spacing.lg, gap: 12, paddingBottom: 32 }}
        renderItem={({ item }) => <InviteCard inv={item} onDecide={tab === 'pending' ? decide : undefined} />}
        ListEmptyComponent={<Empty icon="mail-open-outline" title={sp(tab === 'pending' ? 'sp.gr.noPending' : 'sp.gr.noPast')} />}
      />
    </Screen>
  )
}

function InviteCard({ inv, onDecide }: { inv: GroupInviteView; onDecide?: (i: GroupInviteView, accept: boolean) => void }) {
  const t = useTheme()
  const sp = useSpT()
  const par = useParT()
  const inviter = useDisplayName(inv.inviterId)
  const stateKey: SpKey = inv.state === 'ACCEPTED' || inv.state === 'DECLINED' || inv.state === 'REVOKED' ? `sp.gr.state.${inv.state}` : 'sp.gr.state.EXPIRED'
  return (
    <View style={{ borderRadius: 16, borderWidth: 1, borderColor: t.colors.glassBorder, backgroundColor: t.colors.glassCard, padding: 14, gap: 12 }}>
      <Row gap={12}>
        <GroupAvatar groupId={inv.groupId} size={48} />
        <View style={{ flex: 1 }}>
          <Row><Txt weight="800" size="lg" numberOfLines={1} style={{ flex: 1 }}>{inv.groupName}</Txt><Txt size="xs" muted>{shortDate(inv.createdAt)}</Txt></Row>
          <Txt size="sm" muted numberOfLines={1}>{sp('sp.gr.invitedBy', { name: inviter })}</Txt>
          {onDecide
            ? <Txt size="xs" faint numberOfLines={1}>{par('par.invites.expires', { date: shortDate(inv.expiresAt) })}</Txt>
            : <Txt size="xs" weight="700" color={inv.state === 'ACCEPTED' ? t.colors.success : t.colors.textMuted}>{sp(stateKey)}</Txt>}
        </View>
      </Row>
      {onDecide && (
        <Row gap={12}>
          <Pressable onPress={() => onDecide(inv, false)} accessibilityRole="button" accessibilityLabel={`${sp('sp.gr.decline')} ${inv.groupName}`}
            style={({ pressed }) => [{ flex: 1, height: 40, borderRadius: 20, borderWidth: 1, borderColor: t.colors.glassBorder, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.7 }]}>
            <Txt weight="700">{sp('sp.gr.decline')}</Txt>
          </Pressable>
          <Pressable onPress={() => onDecide(inv, true)} accessibilityRole="button" accessibilityLabel={`${sp('sp.gr.join')} ${inv.groupName}`}
            style={({ pressed }) => [{ flex: 1, height: 40, borderRadius: 20, backgroundColor: BRAND.violet, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.8 }]}>
            <Txt weight="800" color="#fff">{sp('sp.gr.join')}</Txt>
          </Pressable>
        </Row>
      )}
    </View>
  )
}
