import { useEffect, useState } from 'react'
import { View, Pressable, Linking, ActivityIndicator, Alert, Image, Modal, useWindowDimensions } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { Txt, Row } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useMessageStore, type ChatMessage } from '../chat/messageStore'
import { askedItemOf, businessKindOf, exiwavePhoto, photoAspect, optionsOf, priceText, safeLink, titleOf, tokenOf, type BusinessOption } from './businessKinds'
import { APP_CONFIG } from '../../core/config'
import { useBizT } from '../../core/i18n/extra/business'
import type { BusinessItem } from '../../core/crypto/envelope'
import { businessApi, type BusinessEntry, type BusinessReportReason } from '../../modules/business'
import { ApiError } from '../../shared/errors'
import { CategoryTick } from './categoryTick'

/**
 * A menu, button set, product list or product card sent by a business's assistant. Only the newest interactive
 * message of the chat can be tapped (older ones are shown dimmed: the business no longer accepts them).
 */
export function BusinessBlock({ msg, convKey, peerId }: { msg: ChatMessage; convKey: string; peerId: string }) {
  const t = useTheme()
  const biz = useBizT()
  const kind = businessKindOf(msg.body)
  const latestId = useMessageStore((s) => {
    const list = s.byConversation[convKey] ?? []
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i]
      if (!m.fromMe && m.senderId === peerId && tokenOf(m.body) && !(tokenOf(m.body) ?? '').startsWith('alert:')) return m.id
    }
    return null
  })
  const sendSelect = useMessageStore((s) => s.sendSelect)
  const [busy, setBusy] = useState<string | null>(null)
  if (!kind) return null
  // Security alerts ("Was this you?") stay answerable even after newer messages; menus only on the newest one.
  const isAlert = (tokenOf(msg.body) ?? '').startsWith('alert:')
  const active = kind !== 'bcard' && (latestId === msg.id || isAlert)
  const pick = async (o: BusinessOption) => {
    if (!active || busy) return
    setBusy(o.id)
    try { await sendSelect(peerId, { id: o.id, label: o.label }, tokenOf(msg.body)) } catch { Alert.alert(biz('biz.sendFailed')) } finally { setBusy(null) }
  }

  if (kind === 'bcard') return <ProductCard item={msg.body.bcard!} />

  const title = titleOf(msg.body)
  const options = optionsOf(msg.body)
  return (
    <View style={{ gap: 6, minWidth: 220 }}>
      {!!title && <Txt weight="600" color={t.colors.bubbleInText}>{title}</Txt>}
      {options.map((o, i) => (
        <Pressable key={o.id} onPress={() => pick(o)} disabled={!active || !!busy} accessibilityRole="button" accessibilityState={{ disabled: !active }}
          accessibilityLabel={o.label}
          style={({ pressed }) => ({ borderRadius: 12, borderWidth: 1, borderColor: active ? t.colors.primary : t.colors.border, backgroundColor: pressed ? t.colors.accentSoft : 'transparent',
            paddingHorizontal: 12, paddingVertical: 9, opacity: active ? 1 : 0.55 })}>
          <Row gap={8}>
            {kind === 'bproducts' ? <ListThumb uri={exiwavePhoto(o.item?.imageUrl, APP_CONFIG.apiV1)} /> : kind === 'bmenu' ? <Txt size="sm" weight="700" color={t.colors.primary}>{i + 1}</Txt> : null}
            <View style={{ flex: 1 }}>
              <Txt weight="600" color={active ? t.colors.primary : t.colors.textMuted}>{o.label}</Txt>
              {!!o.description && <Txt size="xs" muted>{o.description}</Txt>}
              {!!o.item && <ItemMeta item={o.item} />}
            </View>
            {busy === o.id ? <ActivityIndicator size="small" color={t.colors.primary} /> : kind !== 'bbuttons' && active ? <Ionicons name="chevron-forward" size={16} color={t.colors.textFaint} /> : null}
          </Row>
        </Pressable>
      ))}
      {!active && <Txt size="xs" faint>{biz('biz.older')}</Txt>}
    </View>
  )
}

export function ItemMeta({ item }: { item: BusinessItem }) {
  const t = useTheme()
  const biz = useBizT()
  const price = priceText(item)
  return (
    <Row gap={6}>
      {!!price && <Txt size="sm" weight="700">{price}</Txt>}
      {item.availability === 'OUT_OF_STOCK' && <Txt size="xs" color={t.colors.danger}>{biz('biz.outOfStock')}</Txt>}
      {item.availability === 'LIMITED' && <Txt size="xs" color="#B45309">{biz('biz.limited')}</Txt>}
    </Row>
  )
}

function ProductCard({ item }: { item: BusinessItem }) {
  const t = useTheme()
  const biz = useBizT()
  const link = safeLink(item.url)
  const photo = exiwavePhoto(item.imageUrl, APP_CONFIG.apiV1)
  return (
    <View style={{ gap: 6, minWidth: 220 }}>
      {/* Only photos uploaded to ExiWave are shown; one on the business's own server would tell it who opened the chat. */}
      {!!photo && <ProductPhoto uri={photo} name={item.name} />}
      <Row gap={10}>
        <View style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="bag-handle" size={22} color={t.colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt weight="700" color={t.colors.bubbleInText}>{item.name}</Txt>
          <ItemMeta item={item} />
        </View>
      </Row>
      {!!item.description && <Txt size="sm" color={t.colors.bubbleInText}>{item.description}</Txt>}
      {!!link && (
        <Pressable onPress={() => void Linking.openURL(link)} accessibilityRole="link" accessibilityHint={new URL(link).host}
          style={{ borderRadius: 12, backgroundColor: t.colors.primary, paddingVertical: 9, alignItems: 'center' }}>
          <Row gap={6}><Ionicons name="open-outline" size={16} color={t.colors.primaryText} /><Txt weight="700" color={t.colors.primaryText}>{biz('biz.openLink')}</Txt></Row>
          <Txt size="xs" color={t.colors.primaryText} style={{ opacity: 0.8 }}>{new URL(link).host}</Txt>
        </Pressable>
      )}
    </View>
  )
}

/** Shown at the top of a business chat: who this is, whether ExiWave verified it, and the automated-assistant notice. */
export function BusinessNotice({ name, verified, available, entry }: { name: string; verified: boolean; available: boolean; entry?: BusinessEntry | null }) {
  const t = useTheme()
  const biz = useBizT()
  const [reported, setReported] = useState(false)
  const category = verified ? entry?.category : null
  function report() {
    if (!entry) return
    const send = (reason: BusinessReportReason) => {
      businessApi.report(entry.userId, reason).then(() => { setReported(true); Alert.alert(biz('biz.report'), biz('biz.reported')) },
        (e) => Alert.alert(biz('biz.report'), e instanceof ApiError && e.kind === 'CONFLICT' ? biz('biz.reported') : biz('biz.reportFailed')))
    }
    Alert.alert(biz('biz.report'), biz('biz.reportAsk'), [
      { text: biz('biz.reportScam'), onPress: () => send('SCAM') },
      { text: biz('biz.reportFake'), onPress: () => send('IMPERSONATION') },
      { text: biz('biz.reportSpam'), onPress: () => send('SPAM') }
    ], { cancelable: true })
  }
  return (
    <View style={{ marginHorizontal: 16, marginVertical: 8, padding: 12, borderRadius: 14, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border, gap: 4 }}>
      <Row gap={6}>
        {verified ? <CategoryTick category={category} size={16} fallback={t.colors.success} /> : <Ionicons name="storefront-outline" size={16} color={t.colors.textMuted} />}
        <Txt size="sm" weight="700">{name}</Txt>
        <Txt size="xs" muted style={{ flexShrink: 1 }}>{verified ? (entry?.categoryLabel ? `${biz('biz.verified')} · ${entry.categoryLabel}` : biz('biz.verified')) : biz('biz.unverified')}</Txt>
      </Row>
      <Txt size="xs" muted>{biz('biz.notice')}</Txt>
      {!available && <Txt size="xs" color={t.colors.danger}>{biz('biz.unavailable')}</Txt>}
      {!!entry && !reported && <Pressable onPress={report} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'flex-start', paddingTop: 2 }}>
        <Row gap={4}><Ionicons name="flag-outline" size={13} color={t.colors.danger} /><Txt size="xs" color={t.colors.danger}>{biz('biz.report')}</Txt></Row>
      </Pressable>}
    </View>
  )
}

/** The whole product photo at its own shape (a tall saree photo stays tall — nothing is cropped), and full screen on tap. */

export function ProductPhoto({ uri, name }: { uri: string; name: string }) {
  const t = useTheme()
  const { width, height } = useWindowDimensions()
  const [aspect, setAspect] = useState(1)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let live = true
    Image.getSize(uri, (w, h) => { if (live) setAspect(photoAspect(w, h)) }, () => undefined)
    return () => { live = false }
  }, [uri])
  return (
    <>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="imagebutton" accessibilityLabel={name} accessibilityHint="Opens the photo full screen">
        <Image source={{ uri }} style={{ width: '100%', aspectRatio: aspect, borderRadius: 12, backgroundColor: t.colors.accentSoft }} resizeMode="contain" />
        <View style={{ position: 'absolute', right: 8, bottom: 8, backgroundColor: 'rgba(0,0,0,0.45)', borderRadius: 14, padding: 5 }}>
          <Ionicons name="expand-outline" size={16} color="#fff" />
        </View>
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)} statusBarTranslucent>
        <Pressable onPress={() => setOpen(false)} style={{ flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }} accessibilityLabel="Close photo">
          <Image source={{ uri }} style={{ width, height: height * 0.9 }} resizeMode="contain" accessibilityLabel={name} />
          <View style={{ position: 'absolute', top: 44, right: 16, backgroundColor: 'rgba(255,255,255,0.15)', borderRadius: 20, padding: 8 }}>
            <Ionicons name="close" size={24} color="#fff" />
          </View>
          <Txt color="#fff" weight="600" style={{ position: 'absolute', bottom: 40, left: 16, right: 16, textAlign: 'center' }}>{name}</Txt>
        </Pressable>
      </Modal>
    </>
  )
}

/** A product's photo in a product list (only photos uploaded to ExiWave); the bag icon when there is none. */
export function ListThumb({ uri }: { uri: string | null }) {
  const t = useTheme()
  if (!uri) return <Ionicons name="bag-handle-outline" size={18} color={t.colors.primary} />
  return <Image source={{ uri }} style={{ width: 52, height: 52, borderRadius: 10, backgroundColor: t.colors.accentSoft }} resizeMode="cover" accessibilityIgnoresInvertColors />
}

/** The product a customer asked about from the Shop, shown above their question in their own chat bubble. */
export function AskedProduct({ msg, mine }: { msg: ChatMessage; mine: boolean }) {
  const t = useTheme()
  const biz = useBizT()
  const item = askedItemOf(msg.body)
  if (!item || !item.name) return null
  const price = priceText(item)
  const fg = mine ? t.colors.bubbleOutText : t.colors.bubbleInText
  return (
    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', padding: 8, borderRadius: 12, backgroundColor: mine ? 'rgba(255,255,255,0.16)' : t.colors.accentSoft, marginBottom: 4, minWidth: 200 }}
      accessibilityLabel={`${biz('biz.youAsked')} ${item.name}${price ? `, ${price}` : ''}`}>
      <ListThumb uri={exiwavePhoto(item.imageUrl, APP_CONFIG.apiV1)} />
      <View style={{ flex: 1 }}>
        <Txt size="xs" color={fg} style={{ opacity: 0.8 }}>{biz('biz.youAsked')}</Txt>
        <Txt weight="700" color={fg} numberOfLines={2}>{item.name}</Txt>
        {!!price && <Txt size="sm" weight="700" color={fg}>{price}</Txt>}
      </View>
    </View>
  )
}
