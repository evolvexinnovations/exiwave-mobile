import { View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { useQuery } from '@tanstack/react-query'
import { Screen, Txt, Header, Button, Empty, Loader } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { callLinksApi } from '../../modules/round5'
import { startsLater } from '../../features/calls/callLinks'
import { useCallStore } from '../../core/calls/callStore'
import { errorMessage } from '../../shared/errors'
import { shortDate, clockTime } from '../../shared/time'
import { useParT } from '../../core/i18n/extra/parity'

/** Opening a call link (exiwave://call/<token> or the web link): who's calling, when, and Join. */
export default function CallLinkJoin() {
  const { token } = useLocalSearchParams<{ token: string }>()
  const t = useTheme()
  const par = useParT()
  const router = useRouter()
  const join = useCallStore((s) => s.joinLinkCall)
  const q = useQuery({ queryKey: ['call-link', token], queryFn: () => callLinksApi.preview(token!), enabled: !!token })
  const l = q.data
  if (q.isLoading) return <Screen><Header title="" onBack={() => router.back()} /><Loader /></Screen>
  if (!l) return <Screen><Header title={par('par.cl.title')} onBack={() => router.back()} /><Empty icon="link-outline" title={par('par.cl.gone')} message={errorMessage(q.error, '')} /></Screen>
  const name = l.title || par(l.media === 'video' ? 'par.cl.videoCall' : 'par.cl.voiceCall')
  const later = startsLater(l.scheduledAt, 10)
  return (
    <Screen>
      <Header title={par('par.cl.title')} onBack={() => router.back()} />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: t.spacing.xl, gap: 12 }}>
        <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={l.media === 'video' ? 'videocam' : 'call'} size={44} color={t.colors.primary} />
        </View>
        <Txt weight="800" size="xl" style={{ textAlign: 'center' }}>{name}</Txt>
        <Txt muted style={{ textAlign: 'center' }}>{par('par.cl.from', { name: l.mine ? par('par.cl.you') : l.creatorName })}</Txt>
        {l.scheduledAt && <Txt color={t.colors.primary}>{shortDate(l.scheduledAt)} {clockTime(l.scheduledAt)}</Txt>}
        {l.inCall > 0 && <Txt size="sm" muted>{par('par.cl.inCall', { n: l.inCall })}</Txt>}
        {later && <Txt size="sm" muted style={{ textAlign: 'center' }}>{par('par.cl.earlyHint')}</Txt>}
        <Button title={par('par.cl.join')} icon={l.media === 'video' ? 'videocam' : 'call'} style={{ alignSelf: 'stretch', marginTop: 12 }}
          onPress={() => { void join(l.token, l.media === 'video' ? 'VIDEO' : 'AUDIO', name); router.back() }} />
      </View>
    </Screen>
  )
}
