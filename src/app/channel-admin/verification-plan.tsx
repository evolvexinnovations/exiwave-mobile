import { useState } from 'react'
import { View, ScrollView, Pressable, Linking, Alert } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import * as WebBrowser from 'expo-web-browser'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Screen, Header, Txt, Loader, Empty, Button } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { channelsApi, type ChannelPlanId } from '../../modules/round5'
import { VerifiedBadge } from '../../features/verified/VerifiedBadge'
import { payUrl, rupees, useCpT, type CpKey } from '../../features/channels/channelPlan'
import { errorMessage } from '../../shared/errors'

const PURPLE = '#A855F7'

/**
 * 23 Dec (owner mockup screen 6): Select Verification Plan — Monthly ₹499 / Yearly ₹4,999 (Save 17%).
 * "Proceed to Pay" opens ExiWave Web for the Razorpay payment (not in the app: Google Play's billing rules).
 */
export default function VerificationPlanScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const t = useTheme()
  const cp = useCpT()
  const router = useRouter()
  const qc = useQueryClient()
  const [plan, setPlan] = useState<ChannelPlanId>('MONTHLY')
  const [busy, setBusy] = useState(false)
  const back = () => (router.canGoBack() ? router.back() : router.replace(`/channel-admin/get-verified?id=${id}` as never))
  const q = useQuery({ queryKey: ['channel', id, 'plan'], queryFn: () => channelsApi.verificationPlan(id!), enabled: !!id })

  const pay = async () => {
    setBusy(true)
    const url = payUrl(id!, plan)
    try { await WebBrowser.openBrowserAsync(url) } catch {
      try { await Linking.openURL(url) } catch { Alert.alert(cp('cp.select'), cp('cp.openFailed')) }
    } finally {
      setBusy(false)
      // Back from the browser: the payment may have gone through.
      void qc.invalidateQueries({ queryKey: ['channel', id] }); void qc.invalidateQueries({ queryKey: ['channels'] })
    }
  }

  if (q.isLoading) return <Screen><Header title={cp('cp.select')} onBack={back} /><Loader /></Screen>
  if (q.isError || !q.data) return (
    <Screen><Header title={cp('cp.select')} onBack={back} />
      <Empty icon="cloud-offline-outline" title={cp('cp.select')} message={errorMessage(q.error)} actionTitle="Retry" onAction={() => void q.refetch()} />
    </Screen>
  )
  return (
    <Screen>
      <Header title={cp('cp.select')} onBack={back} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: 12, paddingBottom: 40 }}>
        {q.data.plans.map((p) => {
          const on = plan === p.id
          return (
            <Pressable key={p.id} onPress={() => setPlan(p.id)} accessibilityRole="radio" accessibilityState={{ checked: on }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 16, borderWidth: on ? 2 : 1, borderColor: on ? PURPLE : t.colors.glassBorder, backgroundColor: on ? 'rgba(168,85,247,0.12)' : t.colors.glassCard }}>
              <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: on ? PURPLE : t.colors.textMuted, alignItems: 'center', justifyContent: 'center' }}>
                {on && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: PURPLE }} />}
              </View>
              <Txt weight="700">{cp(p.id === 'YEARLY' ? 'cp.yearly' : 'cp.monthly')}</Txt>
              <View style={{ flex: 1 }} />
              <Txt size="sm">{cp(p.id === 'YEARLY' ? 'cp.perYear' : 'cp.perMonth', { p: rupees(p.amountPaise) })}</Txt>
              {!!p.savePercent && <View style={{ backgroundColor: '#16A34A', borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 }}><Txt size="xs" weight="700" color="#fff">{cp('cp.save', { n: p.savePercent })}</Txt></View>}
            </Pressable>
          )
        })}
        <View style={{ borderRadius: 16, borderWidth: 1, borderColor: t.colors.glassBorder, backgroundColor: t.colors.glassCard, padding: 16, gap: 10 }}>
          <Txt size="lg" weight="700">{cp('cp.includes')}</Txt>
          {(['cp.i1', 'cp.i2', 'cp.i3', 'cp.i4'] as CpKey[]).map((k, i) => (
            <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><Ionicons name="checkmark" size={18} color={t.colors.text} /><Txt size="sm">{cp(k)}</Txt>{i === 0 && <VerifiedBadge size={14} />}</View>
          ))}
        </View>
        <Txt size="xs" muted>{cp('cp.payWeb')} {cp('cp.refund')}</Txt>
        <Button title={cp('cp.pay')} variant="gradient" loading={busy} onPress={() => void pay()} />
        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6 }}>
          <Ionicons name="shield-checkmark-outline" size={16} color={t.colors.textMuted} /><Txt size="xs" muted>{cp('cp.secure')}</Txt>
        </View>
      </ScrollView>
    </Screen>
  )
}
