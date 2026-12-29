import { useState } from 'react'
import { View, FlatList, Modal, Pressable, TextInput, Alert, Linking, RefreshControl, Platform, ToastAndroid } from 'react-native'
import { useRouter } from 'expo-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Screen, Header, Txt, Loader, Empty, Button } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { channelsApi, type ChannelVerificationRequest } from '../../modules/round5'
import { verificationApi } from '../../modules/circles'
import { useCaT, type CaKey } from '../../core/i18n/extra/channelAdmin1203'
import { errorMessage } from '../../shared/errors'
import { longDate } from '../../shared/time'
import { compactCount } from '../../features/chat/formatting'
import { cpTranslate } from '../../features/channels/channelPlan'
import { useAppPrefs } from '../../core/prefs/appPrefs'

/** 3 Dec: ExiWave reviewers approve or reject channel verification requests. The server checks the reviewer role. */
export default function ChannelVerificationQueue() {
  const t = useTheme()
  const ca = useCaT()
  const lang = useAppPrefs((p) => p.language)
  const router = useRouter()
  const qc = useQueryClient()
  const roles = useQuery({ queryKey: ['verification', 'roles'], queryFn: verificationApi.roles })
  const q = useQuery({ queryKey: ['channels', 'verification', 'queue'], queryFn: () => channelsApi.verificationQueue(0), enabled: !!roles.data?.reviewer })
  const [rejecting, setRejecting] = useState<ChannelVerificationRequest | null>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const back = () => (router.canGoBack() ? router.back() : router.replace('/settings' as never))

  const decide = async (r: ChannelVerificationRequest, approve: boolean, note?: string) => {
    setBusy(r.id)
    try {
      await channelsApi.decideVerification(r.id, approve, note)
      if (Platform.OS === 'android') ToastAndroid.show(ca('ca.review.done'), ToastAndroid.SHORT)
      setRejecting(null); setReason('')
      await Promise.all([q.refetch(), qc.invalidateQueries({ queryKey: ['channel', r.channelId] })])
    } catch (e) { Alert.alert(ca('ca.review.title'), errorMessage(e)) } finally { setBusy(null) }
  }

  if (roles.isLoading) return <Screen><Header title={ca('ca.review.title')} onBack={back} /><Loader /></Screen>
  if (!roles.data?.reviewer) return <Screen><Header title={ca('ca.review.title')} onBack={back} /><Empty icon="lock-closed-outline" title={ca('ca.review.only')} /></Screen>
  const items = q.data?.items ?? []

  return (
    <Screen>
      <Header title={ca('ca.review.title')} subtitle={q.data ? String(q.data.totalItems) : undefined} onBack={back} />
      {q.isLoading ? <Loader /> : q.isError ? (
        <Empty icon="cloud-offline-outline" title={ca('ca.loadFailed')} message={errorMessage(q.error)} actionTitle={ca('ca.retry')} onAction={() => void q.refetch()} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(r) => r.id}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}
          contentContainerStyle={{ padding: t.spacing.lg, gap: 12, flexGrow: items.length ? undefined : 1 }}
          ListEmptyComponent={<Empty icon="checkmark-done-outline" title={ca('ca.review.empty')} />}
          renderItem={({ item: r }) => (
            <View style={{ padding: 14, borderRadius: 16, backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.border, gap: 6 }}>
              <Pressable onPress={() => router.push(`/channel/${r.channelId}` as never)} accessibilityRole="link">
                <Txt weight="800" numberOfLines={1}>{r.channelName}</Txt>
              </Pressable>
              {!!r.plan && <View style={{ alignSelf: 'flex-start', backgroundColor: '#7C3AED', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
                <Txt size="xs" weight="700" color="#fff">{cpTranslate(lang, 'cp.paidTag', { plan: cpTranslate(lang, r.plan === 'YEARLY' ? 'cp.yearly' : 'cp.monthly') })}</Txt></View>}
              <Txt size="xs" muted>{ca('ca.review.followers', { n: compactCount(r.followers) })} · {longDate(r.createdAt)}</Txt>
              <Txt weight="600">{r.orgName} · {ca(`ca.cat.${r.category}` as CaKey)}</Txt>
              {!!r.website && <Pressable onPress={() => void Linking.openURL(r.website!)} accessibilityRole="link"><Txt size="sm" color={t.colors.primary}>{r.website}</Txt></Pressable>}
              {!!r.officialEmail && <Txt size="sm" selectable>{r.officialEmail}</Txt>}
              {!!r.note && <Txt size="sm" muted>{r.note}</Txt>}
              <Txt size="xs" faint>{ca('ca.review.by', { name: r.requestedByName })}</Txt>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
                <Button title={ca('ca.review.reject')} variant="secondary" style={{ flex: 1 }} disabled={!!busy} onPress={() => { setReason(''); setRejecting(r) }} />
                <Button title={ca('ca.review.approve')} variant="gradient" style={{ flex: 1 }} loading={busy === r.id} disabled={!!busy} onPress={() => void decide(r, true)} />
              </View>
            </View>
          )}
        />
      )}

      <Modal visible={!!rejecting} transparent animationType="fade" onRequestClose={() => setRejecting(null)}>
        <Pressable onPress={() => setRejecting(null)} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'center', padding: 24 }}>
          <Pressable onPress={() => {}} style={{ backgroundColor: t.colors.card, borderRadius: 20, padding: 18, gap: 12 }}>
            <Txt weight="800">{rejecting?.channelName}</Txt>
            <Txt size="sm" muted>{ca('ca.review.reason')}</Txt>
            <TextInput value={reason} onChangeText={setReason} maxLength={500} multiline autoFocus placeholderTextColor={t.colors.textFaint}
              style={{ minHeight: 90, borderRadius: 12, borderWidth: 1, borderColor: t.colors.border, backgroundColor: t.colors.surface, color: t.colors.text, padding: 12, textAlignVertical: 'top' }} />
            <Button title={ca('ca.review.reject')} variant="danger" disabled={!reason.trim()} loading={!!rejecting && busy === rejecting.id}
              onPress={() => { if (rejecting) void decide(rejecting, false, reason.trim()) }} />
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  )
}
