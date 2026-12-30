import { useCa30T } from '../core/i18n/extra/channelAdmin1230'
import { ChannelAdminsSheet } from '../features/channels/ChannelAdminsSheet'
import { openChannelImage } from '../features/channels/openChannelImage'
import { useT28 } from '../core/i18n/extra/tester1228'
import { useState } from 'react'
import { ScrollView, View, Pressable, Image, Alert, Modal, Platform, ToastAndroid } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import { LinearGradient } from 'expo-linear-gradient'
import * as ImagePicker from 'expo-image-picker'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Screen, Txt, Row, Loader, Empty } from '../ui/components'
import { useTheme, BRAND } from '../ui/theme'
import { channelsApi, type ChannelStatus } from '../modules/round5'
import { useT7, t7Now } from '../core/i18n/extra/tester1223'
import { useSpT } from '../core/i18n/extra/space1223'
import { useT } from '../core/i18n'
import { compactCount } from '../features/chat/formatting'
import { shortDate, clockTime, shortTime } from '../shared/time'
import { errorMessage } from '../shared/errors'
import { useAuthedImage } from '../hooks/useAvatar'
import { useTransferMedia, base64ToBytes } from '../features/chat/attachments'
import { PhotoCropper, type CroppedPhoto } from '../ui/PhotoCropper'
import { ComposeStatus } from '../features/status/ComposeStatus'
import { ChannelBadge } from './channels'

/**
 * 23 Dec (tester rows 24–30, 36–43 + owner mockup "Channel Info" / "Channel – Status Tab"): banner, photo, name,
 * "Channel · followers", category chip, then two tabs.
 * - Channel Info: About, Media / Links / Files, Followers, Created On, Created By, Verification.
 * - Status: (admins) Post Status, then the live statuses, newest first, with views; ⋮ → View / Viewers / Delete.
 * The creator is shown by name only (never a phone number). Followers lists stay admin-only (followers never see each other).
 */
export default function ChannelInfo() {
  const t = useTheme()
  const t7 = useT7()
  const t28 = useT28()
  const sp = useSpT()
  const tr = useT()
  const router = useRouter()
  const qc = useQueryClient()
  const { id, tab: tabParam } = useLocalSearchParams<{ id: string; tab?: string }>()
  const [tab, setTab] = useState<'info' | 'status'>(tabParam === 'status' ? 'status' : 'info')
  const q = useQuery({ queryKey: ['channel', id, 'info'], queryFn: () => channelsApi.info(id!), enabled: !!id })
  const shared = useQuery({ queryKey: ['channel', id, 'shared'], queryFn: () => channelsApi.shared(id!), enabled: !!id })
  const statuses = useQuery({ queryKey: ['channel', id, 'status'], queryFn: () => channelsApi.statuses(id!), enabled: !!id })
  const [composing, setComposing] = useState(false)
  // 30 Dec (owner): Admins list and Transfer ownership.
  const [adminsSheet, setAdminsSheet] = useState<null | 'admins' | 'transfer'>(null)
  const ca30 = useCa30T()
  const [sheet, setSheet] = useState<ChannelStatus | null>(null)
  const [crop, setCrop] = useState<{ kind: 'banner' | 'photo'; uri: string; width: number; height: number } | null>(null)
  const c = q.data?.channel
  // The same cached image the badge shows (one request).
  const photo = useAuthedImage(c?.avatarUpdatedAt ? `ch:${id}` : null, c?.avatarUpdatedAt, () => channelsApi.avatarImage(id!))
  const banner = useAuthedImage(c?.bannerUpdatedAt ? `chb:${id}` : null, c?.bannerUpdatedAt, () => channelsApi.bannerImage(id!))
  if (q.isLoading) return <Screen><Loader /></Screen>
  if (!q.data || !c) return <Screen><Empty icon="radio-outline" title={t7('t7.ci.info')} message={errorMessage(q.error, '')} /></Screen>
  const isAdmin = !!c.myRole
  const followersLine = c.followers === 1 ? sp('sp.ch.follower1') : sp('sp.ch.followers', { n: compactCount(c.followers) })
  const sharedCount = (shared.data?.media.length ?? 0) + (shared.data?.links.length ?? 0) + (shared.data?.files ?? 0)
  const list = statuses.data ?? []

  async function pick(kind: 'banner' | 'photo') {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync()
    if (!perm.granted) { Alert.alert(tr('common.permissionNeeded'), tr('group.permPhoto')); return }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, allowsEditing: false })
    if (r.canceled || !r.assets?.[0]) return
    const a = r.assets[0]
    setCrop({ kind, uri: a.uri, width: a.width, height: a.height })
  }
  async function upload(kind: 'banner' | 'photo', p: CroppedPhoto) {
    setCrop(null)
    try {
      const bytes = base64ToBytes(p.base64)
      if (kind === 'banner') await channelsApi.setBanner(id!, bytes, p.mime); else await channelsApi.setAvatar(id!, bytes, p.mime)
      await qc.invalidateQueries({ queryKey: ['channel', id] })
      void qc.invalidateQueries({ queryKey: ['channels'] })
    } catch (e) { Alert.alert(tr('common.notSaved'), errorMessage(e)) }
  }
  function remove(s: ChannelStatus) {
    setSheet(null)
    Alert.alert(t7('t7.st.delete'), t7('t7.st.deleteQ'), [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: t7('t7.st.delete'), style: 'destructive', onPress: () => void (async () => {
        try { await channelsApi.deleteStatus(id!, s.id); await statuses.refetch(); void qc.invalidateQueries({ queryKey: ['channels', 'statusFeed'] }) } catch (e) { Alert.alert(t7('t7.st.delete'), errorMessage(e)) }
      })() }
    ])
  }
  const openStatus = (s: ChannelStatus) => router.push({ pathname: '/channel-status', params: { id: id!, start: s.id } } as never)

  const row = (icon: keyof typeof Ionicons.glyphMap, label: string, value?: string, onPress?: () => void, accent?: boolean) => (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined} accessibilityLabel={value ? `${label}, ${value}` : label}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 13 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Ionicons name={icon} size={20} color={accent ? '#3B82F6' : t.colors.text} />
      <Txt weight="700" style={{ flex: 1 }}>{label}</Txt>
      {!!value && <Txt size="sm" muted numberOfLines={1} style={{ maxWidth: '45%' }}>{value}</Txt>}
      {onPress && <Ionicons name="chevron-forward" size={18} color={t.colors.textMuted} />}
    </Pressable>
  )
  const divider = <View style={{ height: 1, backgroundColor: t.colors.border, marginLeft: 46 }} />
  const card = { borderRadius: 14, borderWidth: 1, borderColor: t.colors.glassBorder, backgroundColor: t.colors.glassCard, overflow: 'hidden' } as const

  return (
    <Screen>
      <Row style={{ paddingHorizontal: t.spacing.lg, paddingVertical: 8 }} gap={10}>
        <Pressable onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel={tr('common.back')}><Ionicons name="chevron-back" size={26} color={t.colors.text} /></Pressable>
        <Txt size="lg" weight="800" numberOfLines={1} style={{ flexShrink: 1 }}>{c.name}</Txt>
        {c.verified && <Ionicons name="checkmark-circle" size={20} color="#3B82F6" />}
      </Row>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        {/* banner + photo */}
        {/* 28 Dec (tester rows 22–23): tapping the cover / photo opens it full screen; admins change them with the small
            image button (long-press works too). */}
        <Pressable onPress={() => { if (!openChannelImage(banner, t28('t28.ch.cover'), `${c.name}-cover`) && isAdmin) void pick('banner') }} onLongPress={isAdmin ? () => void pick('banner') : undefined}
          disabled={!banner && !isAdmin} accessibilityRole="imagebutton" accessibilityLabel={banner ? t28('t28.ch.cover') : isAdmin ? t7('t7.ci.changeBanner') : undefined}
          style={{ marginHorizontal: t.spacing.lg, height: 92, borderRadius: 14, overflow: 'hidden' }}>
          {banner
            ? <Image source={{ uri: banner }} style={{ width: '100%', height: '100%' }} />
            : <LinearGradient colors={['#2E0A6B', '#7C3AED', '#C026D3', '#2E0A6B']} start={{ x: 0, y: 0.2 }} end={{ x: 1, y: 0.8 }} style={{ flex: 1 }} />}
          {isAdmin && <Pressable onPress={() => void pick('banner')} hitSlop={8} accessibilityRole="button" accessibilityLabel={t7('t7.ci.changeBanner')} style={{ position: 'absolute', right: 8, bottom: 8, width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="image-outline" size={17} color="#fff" /></Pressable>}
        </Pressable>
        <View style={{ alignItems: 'center', marginTop: -44, gap: 4 }}>
          <View collapsable={false}>
            <Pressable onPress={() => { if (!openChannelImage(photo, t28('t28.ch.photo'), `${c.name}-photo`) && isAdmin) void pick('photo') }} onLongPress={isAdmin ? () => void pick('photo') : undefined}
              disabled={!photo && !isAdmin} accessibilityRole="imagebutton" accessibilityLabel={photo ? t28('t28.ch.photo') : isAdmin ? t7('t7.ci.changePhoto') : undefined}
              style={{ borderRadius: 48, borderWidth: 3, borderColor: t.colors.bg }}>
              <ChannelBadge size={84} name={c.name} id={c.id} avatarUpdatedAt={c.avatarUpdatedAt} />
            </Pressable>
            {isAdmin && <Pressable onPress={() => void pick('photo')} hitSlop={8} accessibilityRole="button" accessibilityLabel={t7('t7.ci.changePhoto')} style={{ position: 'absolute', right: -2, bottom: 2, width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="image-outline" size={16} color="#fff" /></Pressable>}
          </View>
          <Row gap={6}>
            <Txt size="xl" weight="800">{c.name}</Txt>
            {c.verified && <Ionicons name="checkmark-circle" size={20} color="#3B82F6" />}
          </Row>
          <Txt size="sm" muted>{t7('t7.ch.channelN', { n: followersLine })}</Txt>
          <View style={{ paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12, backgroundColor: BRAND.violet, marginTop: 4 }}>
            <Txt size="xs" weight="800" color="#fff">{sp(`sp.cat.${c.category ?? 'OTHER'}`)}</Txt>
          </View>
        </View>

        {/* Channel Info | Status */}
        <View style={{ flexDirection: 'row', marginHorizontal: t.spacing.lg, marginTop: 14, marginBottom: 12, borderRadius: 22, borderWidth: 1, borderColor: t.colors.glassBorder, overflow: 'hidden' }}>
          {(['info', 'status'] as const).map((k) => {
            const on = tab === k
            return (
              <Pressable key={k} onPress={() => setTab(k)} accessibilityRole="tab" accessibilityState={{ selected: on }}
                style={{ flex: 1, height: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? BRAND.violet : 'transparent' }}>
                <Txt weight="800" size="sm" color={on ? '#fff' : t.colors.text}>{t7(k === 'info' ? 't7.tab.info' : 't7.tab.status')}</Txt>
              </Pressable>
            )
          })}
        </View>

        {tab === 'info' ? (
          <View style={{ paddingHorizontal: t.spacing.lg, gap: 12 }}>
            <View style={card}>
              {row('information-circle-outline', t7('t7.ci.about'), undefined, () => router.push({ pathname: '/channel-about', params: { id: id! } } as never))}
              {divider}
              {row('images-outline', t7('t7.ci.media'), t7('t7.ci.items', { n: sharedCount }), () => router.push({ pathname: '/channel-media', params: { id: id! } } as never))}
              {divider}
              {row('people-outline', t7('t7.ci.followers'), compactCount(c.followers), () => {
                if (isAdmin) router.push(`/channel-admin/followers?id=${c.id}` as never)
                else Alert.alert(t7('t7.ci.followers'), t7('t7.ci.followersPrivate'))
              })}
              {divider}
              {row('calendar-outline', t7('t7.ci.createdOn'), shortDate(c.createdAt))}
              {divider}
              {row('person-outline', t7('t7.ci.createdBy'), q.data.ownerName || '—')}
              {isAdmin && <>{divider}{row('shield-half-outline', ca30('ca30.admins'), String(q.data.admins), () => setAdminsSheet('admins'))}</>}
              {c.myRole === 'OWNER' && <>{divider}{row('swap-horizontal-outline', ca30('ca30.transfer'), undefined, () => setAdminsSheet('transfer'))}</>}
            </View>
            <View style={[card, { borderColor: BRAND.violet }]}>
              {row('checkmark-circle', t7('t7.ci.verification'), t7(c.verified ? 't7.ci.isVerified' : 't7.ci.notVerified'),
                isAdmin ? () => router.push(`/channel-admin/get-verified?id=${c.id}` as never) : undefined, true)}
            </View>
          </View>
        ) : (
          <View style={{ paddingHorizontal: t.spacing.lg, gap: 10 }}>
            {isAdmin && (
              <Pressable onPress={() => setComposing(true)} accessibilityRole="button"
                style={({ pressed }) => [{ height: 44, borderRadius: 12, borderWidth: 1.5, borderColor: BRAND.violet, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 }, pressed && { opacity: 0.75 }]}>
                <Ionicons name="add" size={20} color={t.colors.text} />
                <Txt weight="800">{t7('t7.st.post')}</Txt>
              </Pressable>
            )}
            <Txt weight="700" muted>{t7('t7.st.list')}</Txt>
            {statuses.isLoading ? <Loader /> : list.length === 0
              ? <Txt muted style={{ textAlign: 'center', paddingVertical: 24 }}>{t7(isAdmin ? 't7.st.noneAdmin' : 't7.st.none')}</Txt>
              : list.map((s) => <StatusRow key={s.id} s={s} admin={isAdmin} onOpen={() => openStatus(s)} onMenu={() => setSheet(s)} />)}
          </View>
        )}
      </ScrollView>

      {/* ⋮ on a status (mockup "Status Options") */}
      <Modal visible={!!sheet} transparent animationType="fade" onRequestClose={() => setSheet(null)} statusBarTranslucent>
        <Pressable onPress={() => setSheet(null)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'flex-end' }}>
          {sheet && (
            <Pressable onPress={() => {}} style={{ margin: 12, marginBottom: 24, borderRadius: 20, backgroundColor: (t.dark ? '#1C1238' : t.colors.surface), borderWidth: 1, borderColor: '#7C3AED', padding: 8 }}>
              {([
                ['eye-outline', t7('t7.st.viewStatus'), () => { const s = sheet; setSheet(null); openStatus(s) }],
                ...(isAdmin ? [['stats-chart-outline', t7('t7.st.viewers', { n: sheet.viewCount ?? 0 }), () => { const s = sheet; setSheet(null); router.push({ pathname: '/channel-status-viewers', params: { id: id!, statusId: s.id } } as never) }] as const,
                  ['trash-outline', t7('t7.st.delete'), () => remove(sheet)] as const] : []),
                ['close', tr('common.cancel'), () => setSheet(null)]
              ] as const).map(([icon, label, onPress]) => (
                <Pressable key={label} onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 12, paddingVertical: 14, borderRadius: 12 }, pressed && { backgroundColor: (t.dark ? '#2A1C52' : t.colors.surfaceAlt) }]}>
                  <Ionicons name={icon} size={21} color={icon === 'trash-outline' ? t.colors.danger : '#C4B5FD'} />
                  <Txt weight="700" color={icon === 'trash-outline' ? t.colors.danger : t.colors.text}>{label}</Txt>
                </Pressable>
              ))}
            </Pressable>
          )}
        </Pressable>
      </Modal>
      <ComposeStatus visible={composing} channel={{ id: c.id, name: c.name }} initialMode="image" onClose={() => setComposing(false)}
        onPosted={() => {
          setComposing(false)
          void statuses.refetch()
          if (Platform.OS === 'android') ToastAndroid.show(t7('t7.st.post'), ToastAndroid.SHORT)
        }} />
      <PhotoCropper source={crop} aspect={crop?.kind === 'banner' ? 3 : 1} outputWidth={crop?.kind === 'banner' ? 1200 : 640} onCancel={() => setCrop(null)}
        onDone={(p) => { if (crop) void upload(crop.kind, p) }} />
      {adminsSheet && <ChannelAdminsSheet channelId={c.id} channelName={c.name} mode={adminsSheet} isOwner={c.myRole === 'OWNER'} onClose={() => setAdminsSheet(null)} />}
    </Screen>
  )
}

/** One status in the vertical list: picture / colour, when, views (admins), ⋮. */
function StatusRow({ s, admin, onOpen, onMenu }: { s: ChannelStatus; admin: boolean; onOpen: () => void; onMenu: () => void }) {
  const t = useTheme()
  const t7 = useT7()
  const views = s.viewCount ?? 0
  return (
    <Pressable onPress={onOpen} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: t.colors.border }, pressed && { opacity: 0.75 }]}>
      <StatusThumb s={s} size={52} />
      <View style={{ flex: 1 }}>
        <Txt weight="700">{statusWhen(s.createdAt)}</Txt>
        {admin
          ? <Row gap={5}><Ionicons name="eye-outline" size={14} color={t.colors.textMuted} /><Txt size="sm" muted>{views === 1 ? t7('t7.st.view1') : t7('t7.st.views', { n: views.toLocaleString('en-IN') })}</Txt></Row>
          : !!s.text && <Txt size="sm" muted numberOfLines={1}>{s.text}</Txt>}
      </View>
      <Pressable onPress={onMenu} hitSlop={10} accessibilityRole="button" accessibilityLabel="⋮" style={{ padding: 6 }}><Ionicons name="ellipsis-vertical" size={18} color={t.colors.text} /></Pressable>
    </Pressable>
  )
}

/** Small preview: the photo, a dark tile with ▶ for a video, or the text on its colour. */
export function StatusThumb({ s, size }: { s: ChannelStatus; size: number }) {
  const { uri } = useTransferMedia(s.kind === 'image' ? s.mediaTransferId ?? undefined : undefined, s.mimeType ?? undefined)
  const box = { width: size, height: size, borderRadius: 10, overflow: 'hidden' as const, alignItems: 'center' as const, justifyContent: 'center' as const }
  if (s.kind === 'text') return <View style={[box, { backgroundColor: s.bg ?? '#7C3AED', padding: 4 }]}><Txt size="xs" weight="800" color="#fff" numberOfLines={3} style={{ textAlign: 'center' }}>{s.text}</Txt></View>
  if (s.kind === 'video') return <View style={[box, { backgroundColor: '#2A1C52' }]}><Ionicons name="play" size={size / 2.5} color="#fff" /></View>
  return <View style={[box, { backgroundColor: '#2A1C52' }]}>{uri ? <Image source={{ uri }} style={{ width: size, height: size }} /> : <Ionicons name="image-outline" size={size / 2.5} color="#C4B5FD" />}</View>
}

/** "Today, 10:20 am" / "Yesterday, 4:15 pm" / "Tue, 11:00 am" (shortTime gives the day part like the chat list). */
export function statusWhen(iso: string): string {
  const d = new Date(iso)
  const sameDay = d.toDateString() === new Date().toDateString()
  return sameDay ? `${t7Now('t7.time.today')}, ${clockTime(iso)}` : `${shortTime(iso)}, ${clockTime(iso)}`
}
