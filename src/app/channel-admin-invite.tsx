import { ScrollView, View, Pressable, Image, Alert } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { useState } from 'react'
import { Screen, Txt, Loader, Empty, Button } from '../ui/components'
import { useTheme } from '../ui/theme'
import { channelsApi } from '../modules/round5'
import { useAuthStore } from '../core/auth/authStore'
import { useAuthedImage } from '../hooks/useAvatar'
import { useCa30T } from '../core/i18n/extra/channelAdmin1230'
import { daysLeft } from '../features/channels/adminInvite'
import { errorMessage } from '../shared/errors'

/**
 * 30 Dec (owner, WhatsApp "Channel admin invite" sheet): what being an admin means, "Expires in N days",
 * Accept invite / View channel. The person who sent it sees "Waiting for … to accept" and can cancel it.
 */
export default function ChannelAdminInviteScreen() {
  const t = useTheme()
  const ca = useCa30T()
  const router = useRouter()
  const qc = useQueryClient()
  const myId = useAuthStore((s) => s.userId)
  const { id } = useLocalSearchParams<{ id: string }>()
  const q = useQuery({ queryKey: ['channel-admin-invite', id], queryFn: () => channelsApi.adminInvite(id!), enabled: !!id })
  const inv = q.data
  const photo = useAuthedImage(inv?.channelAvatarUpdatedAt ? `ch:${inv.channelId}` : null, inv?.channelAvatarUpdatedAt ?? null, () => channelsApi.avatarImage(inv!.channelId))
  const [busy, setBusy] = useState<null | 'accept' | 'decline' | 'cancel'>(null)
  const close = () => (router.canGoBack() ? router.back() : router.replace('/channels' as never))
  const refresh = () => Promise.all([q.refetch(), qc.invalidateQueries({ queryKey: ['channels'] }), qc.invalidateQueries({ queryKey: ['channel', inv?.channelId] })])

  async function act(kind: 'accept' | 'decline' | 'cancel') {
    if (!inv) return
    setBusy(kind)
    try {
      if (kind === 'accept') {
        await channelsApi.acceptAdminInvite(inv.id)
        await refresh()
        Alert.alert(ca('ca30.accepted', { channel: inv.channelName }))
        router.replace({ pathname: '/channel/[id]', params: { id: inv.channelId } } as never)
      } else if (kind === 'decline') {
        await channelsApi.declineAdminInvite(inv.id); await refresh(); close()
      } else {
        await channelsApi.revokeAdminInvite(inv.channelId, inv.id); await refresh()
      }
    } catch (e) { Alert.alert(ca('ca30.cardSub'), errorMessage(e)); void q.refetch() } finally { setBusy(null) }
  }

  if (q.isLoading) return <Screen><Loader /></Screen>
  if (!inv) return <Screen><Empty icon="radio-outline" title={ca('ca30.cardSub')} message={errorMessage(q.error, ca('ca30.st.REVOKED'))} /></Screen>
  const forMe = inv.inviteeId === myId
  const pending = inv.status === 'PENDING'
  const days = daysLeft(inv.expiresAt)
  const point = (icon: keyof typeof Ionicons.glyphMap, title: string, sub: string) => (
    <View style={{ flexDirection: 'row', gap: 18, alignItems: 'flex-start' }}>
      <Ionicons name={icon} size={26} color={t.colors.primary} style={{ marginTop: 2 }} />
      <View style={{ flex: 1, gap: 2 }}>
        <Txt weight="700" size="lg">{title}</Txt>
        <Txt muted>{sub}</Txt>
      </View>
    </View>
  )
  return (
    <Screen>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: t.spacing.lg, paddingTop: 8 }}>
        <Pressable onPress={close} hitSlop={12} accessibilityRole="button" accessibilityLabel={ca('ca30.cancel')}><Ionicons name="close" size={26} color={t.colors.textMuted} /></Pressable>
      </View>
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, paddingTop: 8, gap: 26, alignItems: 'stretch' }}>
        <View style={{ alignItems: 'center', gap: 10 }}>
          <View style={{ width: 132, height: 132, borderRadius: 66, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
            {photo ? <Image source={{ uri: photo }} style={{ width: 132, height: 132 }} /> : <Ionicons name="radio-outline" size={60} color={t.colors.textMuted} />}
          </View>
          <Txt weight="800" size="xxl" style={{ textAlign: 'center' }} accessibilityRole="header">{inv.channelName}</Txt>
          <Txt muted>{ca('ca30.cardSub')}</Txt>
        </View>
        {point('create-outline', ca('ca30.r1'), ca('ca30.r1s'))}
        {point('eye-outline', ca('ca30.r2'), ca('ca30.r2s'))}
        {point('shield-outline', ca('ca30.r3'), ca('ca30.r3s'))}
        {pending
          ? <Txt size="sm" muted style={{ textAlign: 'center' }}>{days === 1 ? ca('ca30.expires1') : ca('ca30.expires', { n: days })}</Txt>
          : <Txt weight="700" style={{ textAlign: 'center' }}>{ca(`ca30.st.${inv.status}` as 'ca30.st.EXPIRED')}</Txt>}
        {pending && forMe && (
          <View style={{ gap: 8 }}>
            <Button title={ca('ca30.accept')} variant="gradient" onPress={() => void act('accept')} loading={busy === 'accept'} disabled={!!busy} />
            <Button title={ca('ca30.decline')} variant="ghost" onPress={() => void act('decline')} loading={busy === 'decline'} disabled={!!busy} />
          </View>
        )}
        {pending && !forMe && (
          <View style={{ gap: 8 }}>
            <Txt style={{ textAlign: 'center' }}>{ca('ca30.waiting', { name: inv.inviteeName || '—' })}</Txt>
            <Button title={ca('ca30.cancelInvite')} variant="ghost" onPress={() => void act('cancel')} loading={busy === 'cancel'} disabled={!!busy} />
          </View>
        )}
        <Pressable onPress={() => router.push({ pathname: '/channel/[id]', params: { id: inv.channelId } } as never)} accessibilityRole="button" style={{ alignSelf: 'center', padding: 10 }}>
          <Txt weight="700" color={t.colors.primary}>{ca('ca30.viewChannel')}</Txt>
        </Pressable>
      </ScrollView>
    </Screen>
  )
}
