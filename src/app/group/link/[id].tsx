import { View, ScrollView, Alert, Pressable, Share, ActivityIndicator, Platform, ToastAndroid } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import * as Clipboard from 'expo-clipboard'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Screen, Txt, Header, Card, Row, Divider } from '../../../ui/components'
import { useTheme } from '../../../ui/theme'
import { QrCode } from '../../../ui/QrCode'
import { groupLinksApi } from '../../../modules/parity'
import { groupsApi } from '../../../modules/groups'
import { errorMessage } from '../../../shared/errors'
import { useParT } from '../../../core/i18n/extra/parity'
import { useT } from '../../../core/i18n'

/** Group info → Invite via link: the link, its QR code, copy / share, and (admins) reset. */
export default function GroupInviteLink() {
  const t = useTheme()
  const par = useParT()
  const tr = useT()
  const router = useRouter()
  const qc = useQueryClient()
  const { id } = useLocalSearchParams<{ id: string }>()
  const group = useQuery({ queryKey: ['group', id], queryFn: () => groupsApi.get(id!), enabled: !!id })
  const link = useQuery({ queryKey: ['group', id, 'link'], queryFn: () => groupLinksApi.link(id!), enabled: !!id, retry: false })
  const isAdmin = group.data?.myRole === 'OWNER' || group.data?.myRole === 'ADMIN'
  const url = link.data?.url ?? ''
  const toast = (m: string) => { if (Platform.OS === 'android') ToastAndroid.show(m, ToastAndroid.SHORT) }

  function reset() {
    Alert.alert(par('par.link.reset'), par('par.link.resetQ'), [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: par('par.link.reset'), style: 'destructive', onPress: async () => {
        try { const l = await groupLinksApi.reset(id!); qc.setQueryData(['group', id, 'link'], l) } catch (e) { Alert.alert(tr('chat.failed'), errorMessage(e)) }
      } }
    ])
  }
  const row = (icon: keyof typeof Ionicons.glyphMap, label: string, onPress: () => void, danger?: boolean) => (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ paddingHorizontal: t.spacing.md, paddingVertical: 14 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Row gap={14}><Ionicons name={icon} size={20} color={danger ? t.colors.danger : t.colors.text} /><Txt weight="600" color={danger ? t.colors.danger : undefined}>{label}</Txt></Row>
    </Pressable>
  )

  return (
    <Screen>
      <Header title={par('par.link.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: t.spacing.lg }}>
        {link.isLoading ? <ActivityIndicator color={t.colors.primary} /> : link.isError ? (
          <Txt color={t.colors.danger}>{errorMessage(link.error)}</Txt>
        ) : (
          <>
            <View style={{ alignItems: 'center', gap: 12 }}>
              <View style={{ padding: 12, backgroundColor: '#fff', borderRadius: 16 }}><QrCode value={url} size={200} /></View>
              <Txt weight="800" size="lg">{group.data?.name ?? ''}</Txt>
              <Txt selectable color={t.colors.primary} style={{ textAlign: 'center' }}>{url}</Txt>
              <Txt size="sm" muted style={{ textAlign: 'center' }}>{par('par.link.hint')}</Txt>
            </View>
            <Card style={{ padding: 0, overflow: 'hidden' }}>
              {row('copy-outline', par('par.link.copy'), () => { void Clipboard.setStringAsync(url).then(() => toast(par('par.copied'))) })}
              <Divider />
              {row('share-social-outline', par('par.link.share'), () => { void Share.share({ message: par('par.link.shareText', { name: group.data?.name ?? '', url }) }) })}
              {isAdmin && <><Divider />{row('refresh-outline', par('par.link.reset'), reset, true)}</>}
            </Card>
          </>
        )}
      </ScrollView>
    </Screen>
  )
}
