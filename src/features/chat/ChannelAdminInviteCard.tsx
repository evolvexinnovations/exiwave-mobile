import { View, Pressable, useWindowDimensions } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { channelsApi } from '../../modules/round5'
import { useCa30T } from '../../core/i18n/extra/channelAdmin1230'
import { bubbleCardWidth } from './cardSize'

/** 30 Dec (owner, WhatsApp "Channel admin invite" card): channel name, "Channel admin invite", then "View invite". */
export function ChannelAdminInviteCard({ inviteId, mine, onLongPress }: { inviteId: string; mine: boolean; onLongPress?: () => void }) {
  const t = useTheme()
  const ca = useCa30T()
  const router = useRouter()
  const cardW = bubbleCardWidth(useWindowDimensions().width)
  const q = useQuery({ queryKey: ['channel-admin-invite', inviteId], queryFn: () => channelsApi.adminInvite(inviteId), staleTime: 60_000, retry: 1 })
  const open = () => router.push({ pathname: '/channel-admin-invite', params: { id: inviteId } } as never)
  const fg = mine ? '#fff' : t.colors.text
  const sub = mine ? 'rgba(255,255,255,0.75)' : t.colors.textMuted
  return (
    <Pressable onPress={open} onLongPress={onLongPress} delayLongPress={250} accessibilityRole="button" accessibilityLabel={`${q.data?.channelName ?? ''} ${ca('ca30.cardSub')}`}
      style={({ pressed }) => [{ width: cardW, marginBottom: 6, borderRadius: 12, overflow: 'hidden', backgroundColor: mine ? 'rgba(255,255,255,0.12)' : t.colors.surfaceAlt }, pressed && { opacity: 0.85 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 }}>
        <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: mine ? 'rgba(255,255,255,0.2)' : t.colors.border, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="radio-outline" size={26} color={fg} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt weight="700" numberOfLines={1} color={fg}>{q.data?.channelName ?? ' '}</Txt>
          <Txt size="sm" color={sub}>{ca('ca30.cardSub')}</Txt>
        </View>
      </View>
      <View style={{ borderTopWidth: 1, borderTopColor: mine ? 'rgba(255,255,255,0.2)' : t.colors.border, paddingVertical: 10, alignItems: 'center' }}>
        <Txt weight="700" color={mine ? '#fff' : t.colors.primary}>{ca('ca30.view')}</Txt>
      </View>
    </Pressable>
  )
}
