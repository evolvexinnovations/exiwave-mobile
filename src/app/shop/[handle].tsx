import { useEffect, useMemo, useState } from 'react'
import { View, FlatList, Pressable, TextInput, ActivityIndicator, Image, Modal, ScrollView, Alert, KeyboardAvoidingView, Platform, useWindowDimensions } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Screen, Txt, Row, Header, Empty, IconButton, Chip, Button } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { businessApi, type ShopView } from '../../modules/business'
import { useBizT } from '../../core/i18n/extra/business'
import { APP_CONFIG } from '../../core/config'
import type { BusinessItem } from '../../core/crypto/envelope'
import { exiwavePhoto, priceText, shopChips } from '../../features/business/businessKinds'
import { ItemMeta, ProductPhoto } from '../../features/business/BusinessBlock'
import { CategoryTick } from '../../features/business/categoryTick'
import { useMessageStore } from '../../features/chat/messageStore'
import { VerifiedMark, BADGE_SIZE } from '../../features/verified/VerifiedBadge'

/**
 * A business's Shop: every product with its photo, price and details, by category and searchable. Tap a product for
 * the full photo and details, then "Ask about this" sends the question to the business team with the product attached
 * and opens the chat, where they reply.
 */
export default function Shop() {
  const t = useTheme()
  const biz = useBizT()
  const router = useRouter()
  const { handle } = useLocalSearchParams<{ handle: string }>()
  const [input, setInput] = useState('')
  const [q, setQ] = useState('')
  const [category, setCategory] = useState('')
  const [open, setOpen] = useState<BusinessItem | null>(null)
  const { width } = useWindowDimensions()
  useEffect(() => { const h = setTimeout(() => setQ(input.trim()), 300); return () => clearTimeout(h) }, [input])

  const shop = useInfiniteQuery({
    queryKey: ['shop', handle, category, q],
    queryFn: ({ pageParam }) => businessApi.shop(handle!, { category, q, page: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last: ShopView) => (last.items.hasNext ? last.items.page + 1 : undefined),
    enabled: !!handle,
    staleTime: 60_000
  })
  const first = shop.data?.pages[0]
  const business = first?.business
  const items = useMemo(() => shop.data?.pages.flatMap((p) => p.items.items) ?? [], [shop.data])
  const chips = useMemo(() => shopChips(first?.categories, biz('biz.all')), [first?.categories, biz])
  const cardW = (width - t.spacing.lg * 2 - 12) / 2
  const openChat = () => business && router.push({ pathname: '/chat/[id]', params: { id: business.userId, kind: 'direct' } })

  if (shop.isError && !first) return (
    <Screen>
      <Header title={biz('biz.shop')} onBack={() => router.back()} />
      <Empty icon="storefront-outline" title={biz('biz.shopNotFound')} message={biz('biz.noneHint')} />
    </Screen>
  )

  return (
    <Screen>
      <Header title={business?.displayName ?? biz('biz.shop')} subtitle={business ? `@${business.handle}` : undefined} onBack={() => router.back()}
        right={business ? <IconButton name="chatbubble-ellipses-outline" color={t.colors.primary} label={biz('biz.chat')} onPress={openChat} /> : undefined} />
      {!!business && (
        <Row gap={6} style={{ paddingHorizontal: t.spacing.lg, marginTop: -6, marginBottom: 6 }}>
          <VerifiedMark userId={business.userId} size={BADGE_SIZE.list} />
          {business.verified && <CategoryTick category={business.category} fallback={t.colors.success} size={14} />}
          <Txt size="xs" muted numberOfLines={1} style={{ flex: 1 }}>{business.categoryLabel ? `${biz('biz.verified')} · ${business.categoryLabel}` : business.about}</Txt>
        </Row>
      )}
      <View style={{ marginHorizontal: t.spacing.lg, marginBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: t.colors.surface, borderRadius: t.radius.lg, borderWidth: 1, borderColor: t.colors.border, paddingHorizontal: 12 }}>
        <Ionicons name="search" size={18} color={t.colors.textFaint} />
        <TextInput value={input} onChangeText={setInput} placeholder={biz('biz.searchShop')} placeholderTextColor={t.colors.textFaint} autoCorrect={false}
          style={{ flex: 1, height: 44, color: t.colors.text, fontSize: t.font.md }} accessibilityLabel={biz('biz.searchShop')} />
        {shop.isFetching && <ActivityIndicator size="small" color={t.colors.primary} />}
      </View>
      {chips.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: t.spacing.lg, gap: 8, paddingBottom: 8 }} style={{ flexGrow: 0 }}>
          {chips.map((c) => <Chip key={c.key || 'all'} label={c.label} active={category === c.key} onPress={() => setCategory(c.key)} />)}
        </ScrollView>
      )}
      <FlatList
        data={items}
        keyExtractor={(i) => i.id}
        numColumns={2}
        columnWrapperStyle={{ gap: 12, paddingHorizontal: t.spacing.lg }}
        contentContainerStyle={{ gap: 12, paddingBottom: 32 }}
        onEndReached={() => { if (shop.hasNextPage && !shop.isFetchingNextPage) void shop.fetchNextPage() }}
        onEndReachedThreshold={0.6}
        renderItem={({ item }) => <ShopCard item={item} width={cardW} onPress={() => setOpen(item)} />}
        ListEmptyComponent={shop.isLoading ? <ActivityIndicator style={{ marginTop: 40 }} color={t.colors.primary} />
          : <Empty icon="bag-handle-outline" title={biz('biz.shopEmpty')} message={biz('biz.shopEmptyHint')} actionTitle={biz('biz.chat')} onAction={openChat} />}
        ListFooterComponent={shop.isFetchingNextPage ? <ActivityIndicator style={{ margin: 16 }} color={t.colors.primary} /> : null}
      />
      {!!open && !!business && <ProductSheet item={open} businessUserId={business.userId} available={business.available} onClose={() => setOpen(null)}
        onSent={() => { setOpen(null); openChat() }} />}
    </Screen>
  )
}

function ShopCard({ item, width, onPress }: { item: BusinessItem; width: number; onPress: () => void }) {
  const t = useTheme()
  const photo = exiwavePhoto(item.imageUrl, APP_CONFIG.apiV1)
  const price = priceText(item)
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${item.name}${price ? `, ${price}` : ''}`}
      style={({ pressed }) => ({ width, borderRadius: 14, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border, overflow: 'hidden', opacity: pressed ? 0.85 : 1 })}>
      {photo
        ? <Image source={{ uri: photo }} style={{ width: '100%', aspectRatio: 3 / 4, backgroundColor: t.colors.accentSoft }} resizeMode="cover" accessibilityIgnoresInvertColors />
        : <View style={{ width: '100%', aspectRatio: 3 / 4, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="bag-handle-outline" size={36} color={t.colors.primary} /></View>}
      <View style={{ padding: 8, gap: 2 }}>
        <Txt weight="600" numberOfLines={2}>{item.name}</Txt>
        <ItemMeta item={item} />
      </View>
    </Pressable>
  )
}

/** The product's full photo and details, and "Ask about this". */
function ProductSheet({ item, businessUserId, available, onClose, onSent }: { item: BusinessItem; businessUserId: string; available: boolean; onClose: () => void; onSent: () => void }) {
  const t = useTheme()
  const biz = useBizT()
  const sendAsk = useMessageStore((s) => s.sendAsk)
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const photo = exiwavePhoto(item.imageUrl, APP_CONFIG.apiV1)
  const ideas = [biz('biz.qPrice'), biz('biz.qStock'), biz('biz.qColours'), biz('biz.qDelivery')]
  async function ask() {
    if (busy) return
    setBusy(true)
    try { await sendAsk(businessUserId, item, question.trim() || biz('biz.askDefault')); onSent() }
    catch { Alert.alert(biz('biz.askFailed')) }
    finally { setBusy(false) }
  }
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' }}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close" />
        <View style={{ maxHeight: '92%', backgroundColor: t.colors.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 8 }}>
          <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: t.colors.border, marginBottom: 6 }} />
          <ScrollView contentContainerStyle={{ padding: t.spacing.lg, gap: 10 }} keyboardShouldPersistTaps="handled">
            {!!photo && <ProductPhoto uri={photo} name={item.name} />}
            <Txt size="lg" weight="700">{item.name}</Txt>
            <ItemMeta item={item} />
            {!!item.category && <Txt size="sm" muted>{item.category}</Txt>}
            {!!item.description && <Txt>{item.description}</Txt>}
            {available ? <>
              <View style={{ height: 1, backgroundColor: t.colors.border, marginVertical: 4 }} />
              <Txt size="sm" muted>{biz('biz.askHint')}</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {ideas.map((x) => <Chip key={x} label={x} active={question === x} onPress={() => setQuestion(x)} />)}
              </View>
              <TextInput value={question} onChangeText={setQuestion} placeholder={biz('biz.askPlaceholder')} placeholderTextColor={t.colors.textFaint} multiline maxLength={1000}
                style={{ minHeight: 48, borderWidth: 1, borderColor: t.colors.border, borderRadius: 12, padding: 12, color: t.colors.text, fontSize: t.font.md, backgroundColor: t.colors.surface }}
                accessibilityLabel={biz('biz.askPlaceholder')} />
              <Button title={biz('biz.ask')} icon="chatbubble-ellipses" onPress={ask} loading={busy} />
            </> : <Txt size="sm" color={t.colors.danger}>{biz('biz.noQuestions')}</Txt>}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}
