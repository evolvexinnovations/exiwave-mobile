import { View, Pressable } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useR5T } from '../../core/i18n/extra/r1205'
import { channelsApi } from '../../modules/round5'
import { useStatusTime } from './statusTime'
import { channelsForStatus } from './channelsUnderStatusModel'

/** "Channels" under the status updates (WhatsApp's Updates tab): followed + my own, Explore, New update for admins. */
export function ChannelsUnderStatus() {
  const t = useTheme()
  const r5 = useR5T()
  const router = useRouter()
  const when = useStatusTime()
  const mine = useQuery({ queryKey: ['channels', 'mine'], queryFn: channelsApi.mine, staleTime: 60_000 })
  const list = channelsForStatus(mine.data ?? []).slice(0, 12)
  return (
    <View style={{ marginTop: t.spacing.lg, gap: 8 }}>
      <Row>
        <Txt weight="800" size="lg" style={{ flex: 1 }}>{r5('r5.ch.title')}</Txt>
        <Pressable onPress={() => router.push('/channels')} hitSlop={8} accessibilityRole="button">
          <Txt weight="700" color={t.colors.primary}>{r5('r5.ch.explore')}</Txt>
        </Pressable>
      </Row>
      {list.length === 0 ? (
        <Pressable onPress={() => router.push('/channels')} accessibilityRole="button"
          style={({ pressed }) => [{ padding: 14, borderRadius: 16, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface, flexDirection: 'row', alignItems: 'center', gap: 12 }, pressed && { opacity: 0.7 }]}>
          <Ionicons name="megaphone-outline" size={22} color={t.colors.primary} />
          <Txt size="sm" muted style={{ flex: 1 }}>{r5('r5.ch.empty')}</Txt>
          <Ionicons name="chevron-forward" size={18} color={t.colors.textMuted} />
        </Pressable>
      ) : list.map((c) => (
        <Pressable key={c.id} onPress={() => router.push({ pathname: '/channel/[id]', params: { id: c.id } } as never)} accessibilityRole="button" accessibilityLabel={c.name}
          style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 }, pressed && { opacity: 0.6 }]}>
          <View style={{ width: 50, height: 50, borderRadius: 14, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Txt weight="800" size="lg" color={t.colors.primary}>{(c.name.trim()[0] ?? '#').toUpperCase()}</Txt>
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Row gap={5}>
              <Txt weight="700" numberOfLines={1} style={{ flexShrink: 1 }}>{c.name}</Txt>
              {c.verified && <Ionicons name="checkmark-circle" size={15} color="#3B82F6" />}
              {!!c.myRole && <View style={{ paddingHorizontal: 7, paddingVertical: 1, borderRadius: 8, backgroundColor: t.colors.accentSoft }}><Txt size="xs" weight="800" color={t.colors.primary}>{r5('r5.ch.admin')}</Txt></View>}
            </Row>
            {/* A closed channel (only its admins see it) says so, instead of a New update button that wouldn't work. */}
            <Txt size="sm" muted numberOfLines={1}>{c.closedAt ? `🔒 ${r5('r5.ch.closed')} · ` : ''}{c.lastPostAt ? when(c.lastPostAt) : r5('r5.ch.noPosts')}{c.muted ? ' · 🔕' : ''}</Txt>
          </View>
          {/* Admins post an update to their channel straight from here. */}
          {!!c.myRole && !c.closedAt && (
            <Pressable onPress={() => router.push({ pathname: '/channel/[id]', params: { id: c.id, compose: '1' } } as never)} hitSlop={6} accessibilityRole="button" accessibilityLabel={r5('r5.ch.newUpdate')}
              style={({ pressed }) => [{ paddingHorizontal: 12, height: 34, borderRadius: 17, backgroundColor: t.colors.primary, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 4 }, pressed && { opacity: 0.7 }]}>
              <Ionicons name="add" size={16} color="#fff" />
              <Txt size="xs" weight="800" color="#fff">{r5('r5.ch.newUpdate')}</Txt>
            </Pressable>
          )}
        </Pressable>
      ))}
    </View>
  )
}
