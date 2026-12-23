import { useState } from 'react'
import { View, ActivityIndicator, Alert } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Screen, Txt, Header, Button } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { GroupAvatar } from '../../ui/PhotoAvatar'
import { groupLinksApi } from '../../modules/parity'
import { errorMessage } from '../../shared/errors'
import { useParT } from '../../core/i18n/extra/parity'

/** Opened from an invite link (exiwave://join/<token>, a scanned QR or a pasted link): see the group, then join or ask. */
export default function JoinGroup() {
  const t = useTheme()
  const par = useParT()
  const router = useRouter()
  const qc = useQueryClient()
  const { token } = useLocalSearchParams<{ token: string }>()
  const pv = useQuery({ queryKey: ['join', token], queryFn: () => groupLinksApi.preview(token!), enabled: !!token, retry: false })
  const [busy, setBusy] = useState(false)
  const [requested, setRequested] = useState(false)
  const g = pv.data

  async function join() {
    if (!token || busy) return
    setBusy(true)
    try {
      const r = await groupLinksApi.join(token)
      void qc.invalidateQueries({ queryKey: ['groups'] })
      if (r.status === 'JOINED' && (r.group?.id ?? g?.id)) router.replace({ pathname: '/chat/[id]', params: { id: r.group?.id ?? g!.id, kind: 'group' } })
      else { setRequested(true); void pv.refetch() }
    } catch (e) { Alert.alert(par('par.join.title'), errorMessage(e)) } finally { setBusy(false) }
  }
  async function cancel() {
    if (!token) return
    try { await groupLinksApi.cancelRequest(token); setRequested(false); void pv.refetch() } catch (e) { Alert.alert(par('par.join.title'), errorMessage(e)) }
  }
  const pending = requested || !!g?.requestPending

  return (
    <Screen>
      <Header title={par('par.join.title')} onBack={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))} />
      <View style={{ flex: 1, padding: t.spacing.xl, alignItems: 'center', gap: 14 }}>
        {pv.isLoading ? <ActivityIndicator color={t.colors.primary} /> : pv.isError || !g ? (
          <>
            <Ionicons name="link-outline" size={48} color={t.colors.textFaint} />
            <Txt style={{ textAlign: 'center' }}>{par('par.join.invalid')}</Txt>
          </>
        ) : (
          <>
            <GroupAvatar groupId={g.id} size={96} avatarUpdatedAt={g.avatarUpdatedAt} />
            <Txt size="xl" weight="800" style={{ textAlign: 'center' }}>{g.name}</Txt>
            <Txt muted>{par('par.join.members', { n: g.memberCount })}</Txt>
            {!!g.description && <Txt size="sm" muted style={{ textAlign: 'center' }}>{g.description}</Txt>}
            {g.joinApproval && !g.alreadyMember && <Txt size="sm" muted style={{ textAlign: 'center' }}>{par('par.join.approvalNote')}</Txt>}
            <View style={{ alignSelf: 'stretch', marginTop: t.spacing.lg, gap: 10 }}>
              {g.alreadyMember ? (
                <>
                  <Txt style={{ textAlign: 'center' }}>{par('par.join.already')}</Txt>
                  <Button title={par('par.join.open')} variant="gradient" onPress={() => router.replace({ pathname: '/chat/[id]', params: { id: g.id, kind: 'group' } })} />
                </>
              ) : pending ? (
                <>
                  <Txt style={{ textAlign: 'center' }}>{par('par.join.requested')}</Txt>
                  <Button title={par('par.join.cancel')} variant="secondary" onPress={cancel} />
                </>
              ) : (
                <Button title={par(g.joinApproval ? 'par.join.request' : 'par.join.join')} variant="gradient" loading={busy} onPress={join} />
              )}
            </View>
          </>
        )}
      </View>
    </Screen>
  )
}
