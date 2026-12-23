import { useEffect, useState, useSyncExternalStore } from 'react'
import { PeerAvatar } from '../ui/PhotoAvatar'
import { View, FlatList, Pressable, TextInput, ActivityIndicator, Alert } from 'react-native'
import { useRouter, useLocalSearchParams } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Header, Empty } from '../ui/components'
import { useTheme } from '../ui/theme'
import { businessApi } from '../modules/business'
import { useBizT } from '../core/i18n/extra/business'
import { useBusinessesOn } from '../features/appFeatures/appFeatures'
import { CategoryTick, tickColor as tickColorOf } from '../features/business/categoryTick'
import { getPendingShare, setPendingShare, subscribePendingShare } from '../features/share/shareModel'
import { sendShareToChats } from '../features/share/shareSend'
import { useRMiscT } from '../core/i18n/extra/r1116Misc'

/** Find a verified business (ExiWave Connect) by name or @handle and open a chat with it. */
export default function Businesses() {
  const t = useTheme()
  const biz = useBizT()
  const router = useRouter()
  const [input, setInput] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => { const h = setTimeout(() => setQ(input.trim()), 300); return () => clearTimeout(h) }, [input])
  const bizOn = useBusinessesOn()   // 13 Dec: off = businesses aren't launched; nothing is listed or searched
  const list = useQuery({ queryKey: ['business-directory', q], queryFn: () => businessApi.directory(q), enabled: bizOn, staleTime: 60_000 })
  // Shared from another app through the "ExiConnect" entry of the share sheet (tester row 58):
  // tapping a business sends it to that business's chat instead of just opening it.
  const rm = useRMiscT()
  const { share: shareParam } = useLocalSearchParams<{ share?: string }>()
  const pending = useSyncExternalStore(subscribePendingShare, getPendingShare, getPendingShare)
  const share = shareParam === '1' && pending ? pending : null
  const [sending, setSending] = useState(false)
  async function openBusiness(userId: string, name: string) {
    if (!share) { router.replace({ pathname: '/chat/[id]', params: { id: userId, kind: 'direct' } }); return }
    if (sending) return
    setSending(true)
    try {
      const { skipped } = await sendShareToChats(share, [{ kind: 'direct', id: userId, name }])
      setPendingShare(null)
      if (skipped > 0) Alert.alert(rm('rmisc.share.skipped').replace('{n}', String(skipped)))
      router.replace({ pathname: '/chat/[id]', params: { id: userId, kind: 'direct' } })
    } catch {
      Alert.alert(rm('rmisc.share.failed'))
    } finally { setSending(false) }
  }
  if (!bizOn) return (
    <Screen>
      <Header title={biz('biz.title')} onBack={() => { if (share) setPendingShare(null); router.back() }} />
      <Empty icon="storefront-outline" title={biz('biz.notYet')} message={biz('biz.notYetHint')} />
    </Screen>
  )
  return (
    <Screen>
      <Header title={share ? rm('rmisc.share.connectTitle') : biz('biz.title')} onBack={() => { if (share) setPendingShare(null); router.back() }} />
      {!!share && (
        <View style={{ marginHorizontal: t.spacing.lg, marginBottom: t.spacing.sm, padding: 12, borderRadius: t.radius.lg, backgroundColor: t.colors.accentSoft, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Ionicons name="share-social-outline" size={20} color={t.colors.primary} />
          <View style={{ flex: 1 }}>
            <Txt size="sm" weight="700">{share.files.length > 0 ? share.files.map((f) => f.name).slice(0, 2).join(', ') + (share.files.length > 2 ? ` +${share.files.length - 2}` : '') : (share.text ?? '').slice(0, 60)}</Txt>
            <Txt size="xs" muted>{sending ? rm('rmisc.share.sending') : rm('rmisc.share.connectHint')}</Txt>
          </View>
          {sending && <ActivityIndicator size="small" color={t.colors.primary} />}
        </View>
      )}
      <View style={{ marginHorizontal: t.spacing.lg, marginBottom: t.spacing.sm, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: t.colors.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.colors.border, paddingHorizontal: 12 }}>
        <Ionicons name="search" size={18} color={t.colors.textFaint} />
        <TextInput value={input} onChangeText={setInput} placeholder={biz('biz.search')} placeholderTextColor={t.colors.textFaint} autoCapitalize="none" autoCorrect={false}
          style={{ flex: 1, height: 46, color: t.colors.text, fontSize: t.font.md }} accessibilityLabel={biz('biz.search')} />
        {list.isFetching && <ActivityIndicator size="small" color={t.colors.primary} />}
      </View>
      <FlatList
        data={list.data?.items ?? []}
        keyExtractor={(b) => b.id}
        renderItem={({ item }) => (
          <Pressable onPress={() => { void openBusiness(item.userId, item.displayName) }} disabled={sending} style={{ paddingHorizontal: t.spacing.lg }}
            accessibilityRole="button" accessibilityLabel={`${biz('biz.message')} ${item.displayName}`}>
            <Row style={{ paddingVertical: 10 }}>
              <PeerAvatar name={item.displayName} id={item.userId} size={48} />
              <View style={{ flex: 1 }}>
                <Row gap={6}>
                  <Txt weight="700" numberOfLines={1}>{item.displayName}</Txt>
                  {item.verified && <CategoryTick category={item.category} fallback={t.colors.success} label={item.categoryLabel ? `${biz('biz.verified')} · ${item.categoryLabel}` : biz('biz.verified')} />}
                </Row>
                {item.verified && !!item.categoryLabel && <Txt size="xs" color={tickColorOf(item.category, t.colors.success)} numberOfLines={1}>{item.categoryLabel}</Txt>}
                <Txt size="sm" muted numberOfLines={1}>@{item.handle}{item.about ? ` · ${item.about}` : ''}</Txt>
                {!item.available && <Txt size="xs" color={t.colors.danger}>{biz('biz.unavailable')}</Txt>}
              </View>
              <Pressable onPress={() => router.push({ pathname: '/shop/[handle]', params: { handle: item.handle } })} hitSlop={8} accessibilityRole="button"
                accessibilityLabel={`${biz('biz.shop')} ${item.displayName}`} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, backgroundColor: t.colors.accentSoft }}>
                <Row gap={4}><Ionicons name="storefront-outline" size={16} color={t.colors.primary} /><Txt size="sm" weight="700" color={t.colors.primary}>{biz('biz.shop')}</Txt></Row>
              </Pressable>
              <Ionicons name="chatbubble-ellipses-outline" size={20} color={t.colors.primary} />
            </Row>
          </Pressable>
        )}
        ListEmptyComponent={list.isLoading ? null : <Empty icon="storefront-outline" title={biz('biz.none')} message={biz('biz.noneHint')} />}
      />
    </Screen>
  )
}
