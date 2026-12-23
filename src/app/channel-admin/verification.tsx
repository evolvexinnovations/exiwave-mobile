import { useRef, useState } from 'react'
import { View, ScrollView, Alert } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Screen, Header, Txt, Loader, Empty, Button, Field, Chip } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { channelsApi, CHANNEL_VERIFICATION_CATEGORIES } from '../../modules/round5'
import { useCaT, type CaKey } from '../../core/i18n/extra/channelAdmin1203'
import { verifyProblems, verifyBody, verifyStatus, type VerifyForm } from '../../features/channels/channelAdminModel'
import { errorMessage } from '../../shared/errors'
import { longDate } from '../../shared/time'
import { useKeyboardInset } from '../../ui/keyboard'

/**
 * 3 Dec (owner): ask for a channel's verified badge. Admins see the status; only the owner sends or cancels a
 * request. An ExiWave reviewer decides (admin/channel-verification). The server enforces every rule again.
 */
export default function ChannelVerificationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const t = useTheme()
  const ca = useCaT()
  const router = useRouter()
  const qc = useQueryClient()
  const ch = useQuery({ queryKey: ['channel', id], queryFn: () => channelsApi.get(id!), enabled: !!id })
  const v = useQuery({ queryKey: ['channel', id, 'verification'], queryFn: () => channelsApi.verification(id!), enabled: !!id })
  const [f, setF] = useState<VerifyForm>({ orgName: '', category: null, website: '', officialEmail: '', note: '' })
  const [shown, setShown] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const kbRef = useRef<View>(null)
  const kb = useKeyboardInset(kbRef)
  const back = () => (router.canGoBack() ? router.back() : router.replace(`/channel/${id}` as never))
  const owner = ch.data?.myRole === 'OWNER'

  const refresh = async () => {
    await Promise.all([v.refetch(), qc.invalidateQueries({ queryKey: ['channel', id] }), qc.invalidateQueries({ queryKey: ['channels'] })])
  }
  const send = async () => {
    const problems = verifyProblems(f)
    setShown(problems)
    if (problems.length) return
    setBusy(true)
    try {
      await channelsApi.applyVerification(id!, verifyBody(f))
      await refresh()
    } catch (e) { Alert.alert(ca('ca.verify.title'), errorMessage(e)) } finally { setBusy(false) }
  }
  const cancel = async () => {
    setBusy(true)
    try { await channelsApi.cancelVerification(id!); await refresh() } catch (e) { Alert.alert(ca('ca.verify.title'), errorMessage(e)) } finally { setBusy(false) }
  }

  if (ch.isLoading || v.isLoading) return <Screen><Header title={ca('ca.verify.title')} onBack={back} /><Loader /></Screen>
  if (v.isError || ch.isError) return (
    <Screen><Header title={ca('ca.verify.title')} onBack={back} />
      <Empty icon="cloud-offline-outline" title={ca('ca.loadFailed')} message={errorMessage(v.error ?? ch.error)} actionTitle={ca('ca.retry')} onAction={() => void refresh()} />
    </Screen>
  )
  const st = verifyStatus(v.data)
  const canApply = owner && (st.kind === 'none' || st.kind === 'rejected' || st.kind === 'cancelled')
  const err = (k: 'needOrg' | 'needCategory' | 'needContact' | 'badEmail' | 'badWebsite') =>
    shown.includes(k) ? <Txt size="xs" color={t.colors.danger}>{ca(`ca.verify.${k}` as CaKey)}</Txt> : null

  return (
    <Screen>
      <Header title={ca('ca.verify.title')} subtitle={ch.data?.name} onBack={back} />
      <View ref={kbRef} onLayout={kb.onLayout} style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: t.spacing.lg, gap: 14, paddingBottom: 32 + kb.inset }}>
        <Txt size="sm" muted>{ca('ca.verify.intro')}</Txt>

        {st.kind !== 'none' && (
          <View style={{ padding: 14, borderRadius: 14, backgroundColor: t.colors.surfaceAlt, flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
            <Ionicons name={st.kind === 'verified' ? 'checkmark-circle' : st.kind === 'pending' ? 'time-outline' : st.kind === 'rejected' ? 'close-circle-outline' : 'remove-circle-outline'}
              size={22} color={st.kind === 'verified' ? t.colors.primary : st.kind === 'rejected' ? t.colors.danger : t.colors.textMuted} />
            <View style={{ flex: 1, gap: 4 }}>
              <Txt weight="600">
                {st.kind === 'verified' ? ca('ca.verify.verified', { org: st.org }) : st.kind === 'pending' ? ca('ca.verify.pending')
                  : st.kind === 'rejected' ? ca('ca.verify.rejected', { note: st.note }) : ca('ca.verify.cancelled')}
              </Txt>
              {st.kind === 'verified' && !!v.data?.verifiedAt && <Txt size="xs" muted>{longDate(v.data.verifiedAt)}</Txt>}
              {st.kind === 'pending' && !!v.data?.latest && <Txt size="xs" muted>{v.data.latest.orgName} · {ca(`ca.cat.${v.data.latest.category}` as CaKey)} · {longDate(v.data.latest.createdAt)}</Txt>}
              {st.kind === 'verified' && <Txt size="xs" muted>{ca('ca.verify.renameNote')}</Txt>}
            </View>
          </View>
        )}
        {st.kind === 'pending' && owner && <Button title={ca('ca.verify.cancel')} variant="secondary" loading={busy} onPress={() => void cancel()} />}

        {!owner && st.kind !== 'verified' && st.kind !== 'pending' && <Txt size="sm" muted>{ca('ca.verify.onlyOwner')}</Txt>}

        {canApply && (
          <View style={{ gap: 14 }}>
            <Field label={ca('ca.verify.org')} value={f.orgName} maxLength={120} onChangeText={(orgName) => setF({ ...f, orgName })} />
            {err('needOrg')}
            <Txt size="sm" muted weight="600">{ca('ca.verify.category')}</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {CHANNEL_VERIFICATION_CATEGORIES.map((c) => (
                <Chip key={c} label={ca(`ca.cat.${c}` as CaKey)} active={f.category === c} onPress={() => setF({ ...f, category: c })} />
              ))}
            </View>
            {err('needCategory')}
            <Field label={ca('ca.verify.website')} value={f.website} maxLength={200} autoCapitalize="none" autoCorrect={false} keyboardType="url"
              placeholder="example.com" onChangeText={(website) => setF({ ...f, website })} />
            {err('badWebsite')}
            <Field label={ca('ca.verify.email')} value={f.officialEmail} maxLength={200} autoCapitalize="none" autoCorrect={false} keyboardType="email-address"
              onChangeText={(officialEmail) => setF({ ...f, officialEmail })} />
            {err('badEmail')}
            {err('needContact')}
            <Field label={ca('ca.verify.note')} value={f.note} maxLength={1000} multiline onChangeText={(note) => setF({ ...f, note })}
              style={{ height: undefined, minHeight: 90, paddingTop: 12, textAlignVertical: 'top' }} />
            <Button title={ca('ca.verify.send')} icon="shield-checkmark-outline" variant="gradient" loading={busy} onPress={() => void send()} />
          </View>
        )}
      </ScrollView>
      </View>
    </Screen>
  )
}
