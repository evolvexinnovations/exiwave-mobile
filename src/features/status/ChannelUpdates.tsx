import { View, Pressable, ScrollView } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Txt } from '../../ui/components'
import { useTheme, BRAND } from '../../ui/theme'
import { channelsApi } from '../../modules/round5'
import { useT7 } from '../../core/i18n/extra/tester1223'
import { ChannelBadge } from '../../app/channels'
import { clockTime } from '../../shared/time'
import { useT1229 } from '../../core/i18n/extra/tester1229'

/**
 * 23 Dec (tester row 20, then rows 36–43): the Status of channels I follow shows on the Status tab by itself (no
 * switch) — a ring per channel with a live status, newest first, purple while something is unseen. Tap = watch it.
 * (The full channel list with admin tools stays on the Channels tab, 17 Dec TC20.)
 */
export function ChannelUpdates({ bare = false }: { bare?: boolean } = {}) {
  const t9 = useT1229()
  const t = useTheme()
  const t7 = useT7()
  const router = useRouter()
  const q = useQuery({ queryKey: ['channels', 'statusFeed'], queryFn: channelsApi.statusFeed, staleTime: 60_000 })
  const items = q.data ?? []
  if (items.length === 0) return null
  return (
    <View style={{ gap: 8 }}>
      <Txt size={bare ? 'sm' : 'md'} weight="800">{t7('t7.st.channelUpdates')}</Txt>
      {!bare && <Txt size="xs" muted style={{ marginTop: -6 }}>{t7('t7.st.channelHint')}</Txt>}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
        {items.map((c) => (
          <Pressable key={c.channelId} onPress={() => router.push({ pathname: '/channel-status', params: { id: c.channelId } } as never)} accessibilityRole="button" accessibilityLabel={c.name}
            style={{ width: 68, alignItems: 'center', gap: 4 }}>
            <View style={{ padding: 2, borderRadius: 32, borderWidth: 2, borderColor: c.unseen > 0 ? BRAND.purple : t.colors.border }}>
              <ChannelBadge size={52} name={c.name} id={c.channelId} avatarUpdatedAt={c.avatarUpdatedAt} />
            </View>
            <Txt size="xs" weight="700" numberOfLines={1}>{c.name}</Txt>
            <Txt size="xs" muted numberOfLines={1}>{clockTime(c.latestAt)}</Txt>
            {/* Owner's picture: a small "Channel" tag so it isn't mistaken for a contact's status. */}
            <View style={{ paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, backgroundColor: t.colors.accentSoft }}>
              <Txt size="xs" weight="700" color={BRAND.purple} style={{ fontSize: 10 }}>{t9('st.channelTag')}</Txt>
            </View>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  )
}
