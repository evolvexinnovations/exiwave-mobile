import { useEffect, useState } from 'react'
import { View, ActivityIndicator, Alert } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Screen, Header, Empty } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { businessApi } from '../../modules/business'
import { useBizT } from '../../core/i18n/extra/business'
import { useMessageStore } from '../../features/chat/messageStore'

const CODE = /^[A-Z0-9]{4}-?[A-Z0-9]{4}$/

/**
 * Deep link exiwave://b/<handle> (a business's "chat with us" link or QR code): opens the chat with that business.
 * With ?link=<code> (a one-time code from the business), it first asks whether to link the customer's account
 * for security alerts, and only then sends "LINK <code>" in the chat. With ?shop=1 it opens the business's Shop instead.
 */
export default function BusinessLink() {
  const { handle, link, shop } = useLocalSearchParams<{ handle: string; link?: string; shop?: string }>()
  const router = useRouter()
  const t = useTheme()
  const biz = useBizT()
  const sendDirect = useMessageStore((s) => s.sendDirect)
  const [failed, setFailed] = useState(false)
  const missing = failed || !handle
  useEffect(() => {
    let live = true
    if (!handle) return
    businessApi.byHandle(handle)
      .then((b) => {
        if (!live) return
        if (shop === '1') { router.replace({ pathname: '/shop/[handle]', params: { handle: b.handle } }); return }
        const open = () => router.replace({ pathname: '/chat/[id]', params: { id: b.userId, kind: 'direct' } })
        const code = typeof link === 'string' ? link.trim().toUpperCase() : ''
        if (!CODE.test(code)) { open(); return }
        Alert.alert(b.displayName, biz('biz.linkAsk'), [
          { text: biz('biz.linkNo'), style: 'cancel', onPress: open },
          { text: biz('biz.linkYes'), onPress: () => { void sendDirect(b.userId, `LINK ${code}`).catch(() => {}); open() } }
        ])
      })
      .catch(() => { if (live) setFailed(true) })
    return () => { live = false }
  }, [handle, link, shop, router, biz, sendDirect])
  return (
    <Screen>
      <Header title={biz('biz.title')} onBack={() => router.back()} />
      {missing ? <Empty icon="storefront-outline" title={biz('biz.notFound')} message={biz('biz.noneHint')} />
        : <View style={{ paddingTop: 60 }}><ActivityIndicator color={t.colors.primary} /></View>}
    </Screen>
  )
}
