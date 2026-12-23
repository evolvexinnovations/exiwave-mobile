import { useState } from 'react'
import { FlatList, Pressable, View, Alert } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Screen, Txt, Header, Row, Empty, Loader } from '../ui/components'
import { useTheme, BRAND } from '../ui/theme'
import { circlesApi, type CircleInvitation } from '../modules/circles'
import { CommunityAvatar } from '../features/communities/CommunityUi'
import { useT7 } from '../core/i18n/extra/tester1223'
import { errorMessage } from '../shared/errors'
import { shortDate } from '../shared/time'

type Tab = CircleInvitation['state']

/**
 * 23 Dec (tester row 2): Circle tab ⋮ → My Invitations — Pending (Join / Decline), Accepted (incl. circles someone
 * added me to straight away) and Declined.
 */
export default function CircleInvitations() {
  const t = useTheme()
  const t7 = useT7()
  const router = useRouter()
  const qc = useQueryClient()
  const [tab, setTab] = useState<Tab>('PENDING')
  const q = useQuery({ queryKey: ['circles', 'invitations'], queryFn: circlesApi.invitations })
  const all = q.data ?? []
  const data = all.filter((i) => i.state === tab)
  const pending = all.filter((i) => i.state === 'PENDING').length
  async function decide(i: CircleInvitation, accept: boolean) {
    try {
      if (accept) await circlesApi.accept(i.circleId); else await circlesApi.decline(i.circleId)
      await qc.invalidateQueries({ queryKey: ['circles'] })
      if (accept) router.push({ pathname: '/circle/[id]', params: { id: i.circleId } })
    } catch (e) { Alert.alert(t7('t7.inv.title'), errorMessage(e)) }
  }
  return (
    <Screen>
      <Header title={t7('t7.inv.title')} onBack={() => router.back()} />
      <View style={{ flexDirection: 'row', marginHorizontal: t.spacing.lg, marginBottom: 12, borderRadius: 14, borderWidth: 1, borderColor: t.colors.glassBorder, overflow: 'hidden' }}>
        {(['PENDING', 'ACCEPTED', 'DECLINED'] as const).map((k) => {
          const on = tab === k
          return (
            <Pressable key={k} onPress={() => setTab(k)} accessibilityRole="tab" accessibilityState={{ selected: on }}
              style={{ flex: 1, height: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? BRAND.violet : 'transparent' }}>
              <Txt weight="800" size="sm" color={on ? '#fff' : t.colors.text}>{k === 'PENDING' ? t7('t7.inv.PENDING', { n: pending }) : t7(`t7.inv.${k}`)}</Txt>
            </Pressable>
          )
        })}
      </View>
      {q.isLoading ? <Loader /> : (
        <FlatList
          data={data}
          keyExtractor={(i) => i.circleId}
          contentContainerStyle={data.length === 0 ? { flex: 1 } : { paddingHorizontal: t.spacing.lg, gap: 12, paddingBottom: 32 }}
          renderItem={({ item }) => <InvitationCard i={item} onDecide={item.state === 'PENDING' ? decide : undefined}
            onOpen={item.state === 'ACCEPTED' ? () => router.push({ pathname: '/circle/[id]', params: { id: item.circleId } }) : undefined} />}
          ListEmptyComponent={<Empty icon="mail-open-outline" title={t7(`t7.inv.none.${tab}`)} message={tab === 'PENDING' ? t7('t7.inv.hint') : undefined} />}
        />
      )}
    </Screen>
  )
}

function InvitationCard({ i, onDecide, onOpen }: { i: CircleInvitation; onDecide?: (i: CircleInvitation, accept: boolean) => void; onOpen?: () => void }) {
  const t = useTheme()
  const t7 = useT7()
  const who = i.inviterName || '—'
  const line = i.state === 'PENDING' ? t7('t7.inv.invitedBy', { name: who })
    : i.state === 'ACCEPTED' ? t7('t7.inv.addedBy', { name: who }) : t7('t7.inv.invitedBy', { name: who })
  const when = i.state === 'DECLINED' && i.decidedAt ? t7('t7.inv.declinedOn', { date: shortDate(i.decidedAt) })
    : i.state === 'ACCEPTED' && i.decidedAt ? t7('t7.inv.joinedOn', { date: shortDate(i.decidedAt) }) : t7('t7.inv.members', { n: i.memberCount })
  return (
    <Pressable onPress={onOpen} disabled={!onOpen} accessibilityRole={onOpen ? 'button' : undefined}
      style={{ borderRadius: 16, borderWidth: 1, borderColor: t.colors.glassBorder, backgroundColor: t.colors.glassCard, padding: 14, gap: 12 }}>
      <Row gap={12}>
        <CommunityAvatar circle={{ id: i.circleId, name: i.circleName, avatarUpdatedAt: i.avatarUpdatedAt, coverUpdatedAt: null }} size={48} round />
        <View style={{ flex: 1 }}>
          <Row><Txt weight="800" size="lg" numberOfLines={1} style={{ flex: 1 }}>{i.circleName}</Txt><Txt size="xs" muted>{shortDate(i.invitedAt)}</Txt></Row>
          <Txt size="sm" muted numberOfLines={1}>{line}</Txt>
          <Txt size="xs" faint numberOfLines={1}>{when}</Txt>
        </View>
      </Row>
      {onDecide && (
        <Row gap={12}>
          <Pressable onPress={() => onDecide(i, false)} accessibilityRole="button" accessibilityLabel={`${t7('t7.inv.decline')} ${i.circleName}`}
            style={({ pressed }) => [{ flex: 1, height: 40, borderRadius: 20, borderWidth: 1, borderColor: t.colors.glassBorder, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.7 }]}>
            <Txt weight="700">{t7('t7.inv.decline')}</Txt>
          </Pressable>
          <Pressable onPress={() => onDecide(i, true)} accessibilityRole="button" accessibilityLabel={`${t7('t7.inv.join')} ${i.circleName}`}
            style={({ pressed }) => [{ flex: 1, height: 40, borderRadius: 20, backgroundColor: BRAND.violet, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.8 }]}>
            <Txt weight="800" color="#fff">{t7('t7.inv.join')}</Txt>
          </Pressable>
        </Row>
      )}
    </Pressable>
  )
}
