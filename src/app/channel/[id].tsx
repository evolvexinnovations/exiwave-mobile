import { useR5T } from '../../core/i18n/extra/r1205'
import { useEffect, useRef, useState } from 'react'
import { View, FlatList, Pressable, TextInput, Alert, Share, Image, Modal, Platform, ToastAndroid, ActivityIndicator, KeyboardAvoidingView } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { Ionicons } from '@expo/vector-icons'
import * as Clipboard from 'expo-clipboard'
import * as ImagePicker from 'expo-image-picker'
import { Buffer } from 'buffer'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { Screen, Txt, Header, Row, Button, IconButton, Empty, Loader, Field } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useCa30T } from '../../core/i18n/extra/channelAdmin1230'
import { adminInviteMessage } from '../../features/channels/adminInvite'
import { channelsApi, usernameApi, type Channel, type ChannelPost } from '../../modules/round5'
import { compactCount, topReactions } from '../../features/chat/formatting'
import { FormattedText, MultiForwardPicker, type ForwardTarget } from '../../features/chat/parityUi'
import { ReportSheet } from '../../features/chat/ReportSheet'
import { useMessageStore } from '../../features/chat/messageStore'
import { PeoplePicker } from '../../features/contacts/PeoplePicker'
import { usePpT } from '../../core/i18n/extra/people1221'
import { preparePhoto } from '../../features/chat/preparePhoto'
import { errorMessage, ApiError } from '../../shared/errors'
import { shortDate, clockTime } from '../../shared/time'
import { useParT } from '../../core/i18n/extra/parity'
import { useChannel1202T } from '../../core/i18n/extra/channel1202'
import { useCaT } from '../../core/i18n/extra/channelAdmin1203'
import { useT } from '../../core/i18n'
import { APP_CONFIG } from '../../core/config'
import { ChannelBadge } from '../channels'
import { KeyboardSheet } from '../../features/groups/KeyboardSheet'
import { useKeyboardInset } from '../../ui/keyboard'
import { OfficialMediaBlock } from '../../features/official/OfficialMediaBlock'
import { useSpT } from '../../core/i18n/extra/space1223'
import { channelLink } from '../../features/spaces/spaceModel'
import { useT7 } from '../../core/i18n/extra/tester1223'
import { officialPostMedia } from '../../features/official/officialAccount'

const QUICK = ['👍', '❤️', '😂', '😮', '😢', '🙏']
const imageCache = new Map<string, string>()

/** One channel: the update feed (newest at the bottom), follow / mute / share / report, and — for admins — posting. */
export default function ChannelScreen() {
  // 6 Dec: ?compose=1 (Status → Channels → New update) opens with the update box focused.
  // 23 Dec: ?code= = an invite-only channel's link (lets you follow it).
  const { id, compose, code } = useLocalSearchParams<{ id: string; compose?: string; code?: string }>()
  const t = useTheme()
  const par = useParT()
  const ca30 = useCa30T()
  const r5 = useR5T()
  const tr = useT()
  const router = useRouter()
  const qc = useQueryClient()
  const ch = useQuery({ queryKey: ['channel', id], queryFn: () => channelsApi.get(id!), enabled: !!id })
  const feed = useInfiniteQuery({
    queryKey: ['channel', id, 'posts'],
    queryFn: ({ pageParam }) => channelsApi.posts(id!, pageParam || undefined),
    initialPageParam: '',
    getNextPageParam: (last) => (last.length >= 30 ? last[last.length - 1].createdAt : undefined),
    enabled: !!id,
    // 30 Dec (owner: "when i react in channels its not reflecting for others"): reactions don't come live, so an open
    // channel refreshes its posts every 15 s, and always when it is opened (no 30 s old copy).
    refetchOnMount: 'always',
    refetchInterval: 15_000
  })
  const posts = (feed.data?.pages ?? []).flat()
  const [menu, setMenu] = useState(false)
  const [reporting, setReporting] = useState(false)
  const [acting, setActing] = useState<ChannelPost | null>(null)
  const [forwarding, setForwarding] = useState<ChannelPost | null>(null)
  const [addingAdmin, setAddingAdmin] = useState(false)
  // 21 Dec (tester row 1): invite several contacts at once — each gets the channel's link in a chat.
  const [inviting, setInviting] = useState(false)
  const pp = usePpT()
  // Android edge-to-edge (RN 0.86): the window no longer resizes for the keyboard, so the admin composer
  // at the bottom was hidden under it. Pad the feed + composer by exactly the part the keyboard covers.
  const kbRef = useRef<View>(null)
  const kb = useKeyboardInset(kbRef)
  const c = ch.data
  const isAdmin = !!c?.myRole
  const c12 = useChannel1202T()
  const ca = useCaT()
  // Deleted elsewhere (by the owner on another phone or on the web): drop it from the Channels list too.
  useEffect(() => {
    const e = ch.error
    if (e instanceof ApiError && (e.status === 404 || e.status === 410)) qc.setQueriesData({ queryKey: ['channels', 'mine'] }, (old: Channel[] | undefined) => old?.filter((x) => x.id !== id))
  }, [ch.error, id, qc])
  const toast = (m: string) => { if (Platform.OS === 'android') ToastAndroid.show(m, ToastAndroid.SHORT) }
  const setChannel = (next: Channel) => qc.setQueryData(['channel', id], next)
  const refreshLists = () => qc.invalidateQueries({ queryKey: ['channels'] })
  const updatePost = (p: ChannelPost) => qc.setQueryData(['channel', id, 'posts'], (old: { pages: ChannelPost[][]; pageParams: unknown[] } | undefined) =>
    old ? { ...old, pages: old.pages.map((pg) => pg.map((x) => (x.id === p.id ? p : x))) } : old)
  const fail = (e: unknown) => Alert.alert(tr('chat.failed'), errorMessage(e, tr('common.tryAgainLater')))

  async function follow() { try { setChannel(await channelsApi.follow(id!, code || undefined)); void refreshLists() } catch (e) { fail(e) } }
  async function unfollow() {
    setMenu(false)
    try { await channelsApi.unfollow(id!); await ch.refetch(); void refreshLists() } catch (e) { fail(e) }
  }
  async function toggleMute() {
    setMenu(false)
    if (!c) return
    try { setChannel(await channelsApi.setMuted(id!, !c.muted)); void refreshLists() } catch (e) { fail(e) }
  }
  // 23 Dec: owners / admins of an invite-only channel share the link with its code.
  const link = channelLink(APP_CONFIG.inviteUrl, id!, c?.followPolicy === 'INVITE' ? c?.inviteCode : null)
  const sp = useSpT()
  const t7 = useT7()
  const openInfo = () => router.push({ pathname: '/channel-info', params: { id: id! } } as never)
  function block() {
    setMenu(false)
    if (!c) return
    Alert.alert(sp('sp.ch.block'), sp('sp.ch.blockQ', { name: c.name }), [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: sp('sp.ch.block'), style: 'destructive', onPress: () => void (async () => {
        try { await channelsApi.block(c.id); void refreshLists(); void qc.invalidateQueries({ queryKey: ['channels', 'blocked'] }); toast(sp('sp.ch.blockDone')); router.back() } catch (e) { fail(e) }
      })() }
    ])
  }
  async function newInviteLink() {
    setMenu(false)
    try { setChannel(await channelsApi.newInviteCode(id!)); toast(sp('sp.ch.newLinkDone')) } catch (e) { fail(e) }
  }
  function share() { setMenu(false); void Share.share({ message: par('par.ch.shareText', { name: c?.name ?? '', url: link }) }) }
  function remove() {
    setMenu(false)
    // 11 Dec (owner): deleting removes the channel for everyone; nobody can reopen it.
    Alert.alert(par('par.ch.deleteQ'), c12('c12.deleteHint'), [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: par('par.ch.delete'), style: 'destructive', onPress: async () => {
        try {
          await channelsApi.remove(id!)
          qc.setQueriesData({ queryKey: ['channels', 'dir'] }, (old: { items: Channel[] } | undefined) => old ? { ...old, items: old.items.filter((x) => x.id !== id) } : old)
          // 11 Dec: deleted = gone for everyone (no "closed, reopen later"). Drop it everywhere and leave the screen.
          qc.setQueriesData({ queryKey: ['channels', 'mine'] }, (old: Channel[] | undefined) => old?.filter((x) => x.id !== id))
          qc.removeQueries({ queryKey: ['channel', id] })
          void refreshLists(); toast(c12('c12.deleted')); router.back()
        } catch (e) { fail(e) }
      } }
    ])
  }

  async function react(p: ChannelPost, emoji: string) {
    setActing(null)
    try { updatePost(p.myReaction === emoji ? await channelsApi.unreact(id!, p.id) : await channelsApi.react(id!, p.id, emoji)) } catch (e) { fail(e) }
  }
  function postText(p: ChannelPost) { return [p.text, p.linkUrl].filter(Boolean).join('\n') }
  async function forwardTo(targets: ForwardTarget[]) {
    const p = forwarding
    setForwarding(null)
    if (!p || !c) return
    const text = `${c.name}\n${postText(p)}`
    try {
      for (const tg of targets) {
        if (tg.kind === 'group') await useMessageStore.getState().sendGroup(tg.id, text, { forwarded: true })
        else await useMessageStore.getState().sendDirect(tg.id, text, { forwarded: true })
      }
      toast(par('par.send'))
    } catch (e) { fail(e) }
  }
  async function inviteMany(userIds: string[]) {
    if (!c) return
    const text = par('par.ch.shareText', { name: c.name, url: link })
    let ok = 0
    for (const uid of userIds) {
      try { await useMessageStore.getState().sendDirect(uid, text); ok++ } catch { /* counted below */ }
    }
    setInviting(false)
    if (ok === userIds.length) toast(pp('pp.invited', { n: ok }))
    else Alert.alert(pp('pp.invite'), pp('pp.someFailed', { ok, fail: userIds.length - ok }))
  }
  function deletePost(p: ChannelPost) {
    setActing(null)
    Alert.alert(par('par.ch.deletePostQ'), undefined, [
      { text: tr('common.cancel'), style: 'cancel' },
      { text: par('par.ch.delete'), style: 'destructive', onPress: async () => { try { await channelsApi.deletePost(id!, p.id); void feed.refetch() } catch (e) { fail(e) } } }
    ])
  }

  if (ch.isLoading) return <Screen><Header title="" onBack={() => router.back()} /><Loader /></Screen>
  if (!c) return <Screen><Header title={par('par.ch.title')} onBack={() => router.back()} /><Empty icon="radio-outline" title={par('par.ch.gone')} message={errorMessage(ch.error, '')} /></Screen>

  return (
    <Screen>
      {/* 23 Dec (owner mockup "Empty Update Screen"): photo, name and followers on top — tap = Channel Info; ⋮ = options. */}
      <Row style={{ paddingHorizontal: t.spacing.lg, paddingVertical: 8 }} gap={10}>
        <Pressable onPress={() => router.back()} hitSlop={10} accessibilityRole="button" accessibilityLabel={tr('common.back')}><Ionicons name="chevron-back" size={26} color={t.colors.text} /></Pressable>
        <Pressable onPress={openInfo} accessibilityRole="button" accessibilityLabel={`${c.name}, ${t7('t7.ci.info')}`} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <ChannelBadge size={40} name={c.name} id={c.id} avatarUpdatedAt={c.avatarUpdatedAt} />
          <View style={{ flex: 1 }}>
            <Row gap={4}><Txt weight="800" size="lg" numberOfLines={1} style={{ flexShrink: 1 }}>{c.name}</Txt>{c.verified && <Ionicons name="checkmark-circle" size={16} color="#3B82F6" />}</Row>
            <Txt size="sm" muted>{c.followers === 1 ? r5('r5.ch.follower1') : par('par.ch.followers', { n: compactCount(c.followers) })}</Txt>
          </View>
        </Pressable>
        <IconButton name="ellipsis-vertical" label={par('par.ch.more')} onPress={() => setMenu(true)} />
      </Row>
      {c.verified && (
        <Row gap={6} style={{ paddingHorizontal: t.spacing.lg, paddingBottom: 4 }}>
          <Ionicons name="checkmark-circle" size={16} color={t.colors.primary} />
          <Txt size="sm" weight="600" color={t.colors.primary} numberOfLines={1}>{ca('ca.badge', { org: c.verifiedOrgName || c.name })}</Txt>
        </Row>
      )}
      {!!c.description && <Txt size="sm" muted style={{ paddingHorizontal: t.spacing.lg, paddingBottom: 6 }} numberOfLines={3}>{c.description}</Txt>}
      {!!c.closedAt && (
        <View style={{ marginHorizontal: t.spacing.lg, marginBottom: 8, padding: 12, borderRadius: 14, backgroundColor: t.colors.surfaceAlt, gap: 10 }}>
          <Txt size="sm">{c12('c12.closedBanner')}</Txt>
          
        </View>
      )}
      <View ref={kbRef} onLayout={kb.onLayout} style={{ flex: 1, paddingBottom: kb.inset }}>
      <FlatList
        inverted
        style={{ flex: 1 }}
        data={posts}
        keyExtractor={(p) => p.id}
        onEndReached={() => { if (feed.hasNextPage && !feed.isFetchingNextPage) void feed.fetchNextPage() }}
        onEndReachedThreshold={0.4}
        contentContainerStyle={{ padding: t.spacing.lg, gap: 12, flexGrow: posts.length ? undefined : 1 }}
        renderItem={({ item }) => <PostCard channelId={id!} p={item} onLongPress={() => setActing(item)} onReactPill={() => setActing(item)} />}
        ListEmptyComponent={feed.isLoading ? <Loader /> : isAdmin ? (
          /* 23 Dec (owner mockup "Empty Update Screen"): a megaphone and "Share your first update". */
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
            <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: '#7C3AED', alignItems: 'center', justifyContent: 'center', shadowColor: '#A855F7', shadowOpacity: 0.8, shadowRadius: 20, elevation: 10 }}>
              <Ionicons name="megaphone" size={46} color="#fff" />
            </View>
            <Txt size="lg" weight="800">{t7('t7.cs.firstUpdate')}</Txt>
          </View>
        ) : <View style={{ flex: 1 }}><Empty icon="radio-outline" title={par('par.ch.noPosts')} /></View>}
        ListFooterComponent={feed.isFetchingNextPage ? <ActivityIndicator color={t.colors.primary} /> : null}
      />
      <Txt size="xs" faint style={{ textAlign: 'center', paddingVertical: 4, paddingHorizontal: t.spacing.lg }}>{isAdmin ? par('par.ch.publicNote') : ca('ca.followNote')}</Txt>
      {c.closedAt ? null : isAdmin ? <Composer channelId={id!} compose={compose} onPosted={() => { void feed.refetch(); void refreshLists() }} />
        : !c.following ? <View style={{ padding: t.spacing.lg }}><Button title={par('par.ch.follow')} icon="add" onPress={follow} /></View> : null}
      </View>

      {/* 23 Dec (tester rows 31–35 + owner mockup "Channel Options"): Channel Info, Mute Notifications, Share Channel,
          Copy Link, Block Channel — a menu under ⋮; admin tools follow. */}
      <Modal visible={menu} transparent animationType="fade" onRequestClose={() => setMenu(false)}>
        <Pressable onPress={() => setMenu(false)} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' }}>
          <View style={{ position: 'absolute', top: 56, right: 12, minWidth: 236, backgroundColor: (t.dark ? '#1C1238' : t.colors.surface), borderRadius: 16, borderWidth: 1, borderColor: '#7C3AED', paddingVertical: 6, elevation: 12 }}>
            <MenuRow icon="information-circle-outline" label={t7('t7.ci.info')} onPress={() => { setMenu(false); openInfo() }} />
            {c.following && <MenuRow icon={c.muted ? 'notifications-outline' : 'notifications-off-outline'} label={t7(c.muted ? 't7.cs.unmute' : 't7.cs.mute')} onPress={toggleMute} />}
            <MenuRow icon="share-social-outline" label={t7('t7.cs.share')} onPress={share} />
            <MenuRow icon="copy-outline" label={t7('t7.cs.copy')} onPress={() => { setMenu(false); void Clipboard.setStringAsync(link).then(() => toast(par('par.copied'))) }} />
            <MenuRow icon="person-add-outline" label={pp('pp.invite')} onPress={() => { setMenu(false); setInviting(true) }} />
            {isAdmin && <MenuRow icon="people-outline" label={ca('ca.followers')} onPress={() => { setMenu(false); router.push(`/channel-admin/followers?id=${c.id}` as never) }} />}
            {isAdmin && <MenuRow icon="shield-checkmark-outline" label={ca('ca.verify.menu')} onPress={() => { setMenu(false); router.push(`/channel-admin/verification?id=${c.id}` as never) }} />}
            {isAdmin && <MenuRow icon="person-add-outline" label={ca30('ca30.invite')} onPress={() => { setMenu(false); setAddingAdmin(true) }} />}
            {isAdmin && c.followPolicy === 'INVITE' && <MenuRow icon="link-outline" label={sp('sp.ch.newLink')} onPress={() => void newInviteLink()} />}
            {c.following && c.myRole !== 'OWNER' && <MenuRow icon="exit-outline" label={par('par.ch.unfollow')} onPress={unfollow} />}
            {!c.myRole && <MenuRow icon="ban-outline" label={sp('sp.ch.block')} danger onPress={block} />}
            {!c.myRole && <MenuRow icon="flag-outline" label={par('par.report')} danger onPress={() => { setMenu(false); setReporting(true) }} />}
            {c.myRole === 'OWNER' && !c.closedAt && <MenuRow icon="trash-outline" label={par('par.ch.delete')} danger onPress={remove} />}
          </View>
        </Pressable>
      </Modal>

      <Modal visible={!!acting} transparent animationType="fade" onRequestClose={() => setActing(null)}>
        <Pressable onPress={() => setActing(null)} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'flex-end' }}>
          <View style={{ backgroundColor: t.colors.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingVertical: 12, paddingBottom: 28 }}>
            <Row style={{ justifyContent: 'space-around', paddingHorizontal: 12, paddingBottom: 8 }}>
              {QUICK.map((e) => (
                <Pressable key={e} onPress={() => acting && react(acting, e)} accessibilityRole="button" accessibilityLabel={e}
                  style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: acting?.myReaction === e ? t.colors.accentSoft : 'transparent' }}>
                  <Txt size="xl">{e}</Txt>
                </Pressable>
              ))}
            </Row>
            {!!acting && <ReactionCounts r={acting.reactions} />}
            <MenuRow icon="arrow-redo-outline" label={tr('chat.forward')} onPress={() => { setForwarding(acting); setActing(null) }} />
            {!!acting?.text && <MenuRow icon="copy-outline" label={par('par.copy')} onPress={() => { const p = acting; setActing(null); if (p) void Clipboard.setStringAsync(postText(p)).then(() => toast(par('par.copied'))) }} />}
            <MenuRow icon="share-social-outline" label={par('par.ch.sharePost')} onPress={() => { const p = acting; setActing(null); if (p) void Share.share({ message: `${c.name}\n${postText(p)}\n\n${link}` }) }} />
            {isAdmin && !!acting && <MenuRow icon="trash-outline" label={par('par.ch.deletePost')} danger onPress={() => deletePost(acting)} />}
          </View>
        </Pressable>
      </Modal>

      <MultiForwardPicker visible={!!forwarding} limit={5} onClose={() => setForwarding(null)} onSend={(tg) => { void forwardTo(tg) }} />
      {reporting && <ReportSheet target={{ kind: 'channel', channelId: c.id, name: c.name }} onClose={() => setReporting(false)} onDone={() => { void ch.refetch() }} />}
      <AddAdmin visible={addingAdmin} channelId={c.id} channelName={c.name} onClose={() => setAddingAdmin(false)} />
      <PeoplePicker visible={inviting} exclude={[]} title={pp('pp.invite')} actionLabel={(n) => pp('pp.inviteN', { n })} onClose={() => setInviting(false)} onDone={inviteMany} />
    </Screen>
  )
}

function MenuRow({ icon, label, onPress, danger }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; danger?: boolean }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 12 }, pressed && { backgroundColor: (t.dark ? '#2A1C52' : t.colors.surfaceAlt) }]}>
      <Ionicons name={icon} size={21} color={danger ? t.colors.danger : t.colors.text} />
      <Txt weight="700" color={danger ? t.colors.danger : undefined}>{label}</Txt>
    </Pressable>
  )
}

function ReactionCounts({ r }: { r: Record<string, number> }) {
  const t = useTheme()
  const entries = Object.entries(r).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])
  if (!entries.length) return null
  return <Row style={{ paddingHorizontal: 20, paddingBottom: 6, flexWrap: 'wrap' }} gap={14}>{entries.map(([e, n]) => <Txt key={e} size="sm" color={t.colors.textMuted}>{e} {compactCount(n)}</Txt>)}</Row>
}

function usePostImage(channelId: string, p: ChannelPost): string | null {
  const key = p.hasImage ? `${p.id}:${p.editedAt ?? ''}` : null
  const [uri, setUri] = useState<string | null>(key ? imageCache.get(key) ?? null : null)
  useEffect(() => {
    if (!key || imageCache.has(key)) return
    let alive = true
    channelsApi.image(channelId, p.id).then(({ data, mime }) => {
      const u = `data:${mime};base64,${Buffer.from(data).toString('base64')}`
      imageCache.set(key, u)
      if (alive) setUri(u)
    }).catch(() => {})
    return () => { alive = false }
  }, [key, channelId, p.id])
  return key ? (uri ?? imageCache.get(key) ?? null) : null
}

function PostCard({ channelId, p, onLongPress, onReactPill }: { channelId: string; p: ChannelPost; onLongPress: () => void; onReactPill: () => void }) {
  const t = useTheme()
  const par = useParT()
  const img = usePostImage(channelId, p)
  const top = topReactions(p.reactions)
  return (
    <Pressable onLongPress={onLongPress} delayLongPress={300} accessibilityHint={par('par.ch.postHint')}
      style={{ backgroundColor: t.colors.card, borderRadius: 16, borderWidth: 1, borderColor: t.colors.border, overflow: 'hidden', maxWidth: 520 }}>
      {p.hasImage && (img ? <Image source={{ uri: img }} style={{ width: '100%', aspectRatio: 4 / 3, backgroundColor: t.colors.surfaceAlt }} resizeMode="cover" accessibilityIgnoresInvertColors />
        : <View style={{ width: '100%', aspectRatio: 4 / 3, backgroundColor: t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={t.colors.primary} /></View>)}
      {/* 11 Dec: console announcement media on the official channel (plain https link, see officialPostMedia). */}
      {!!officialPostMedia(channelId, p.mediaUrl) && !!p.mediaType && <View style={{ padding: 8, paddingBottom: 0 }}><OfficialMediaBlock uri={p.mediaUrl!} kind={p.mediaType} /></View>}
      <View style={{ padding: 12, gap: 6 }}>
        {!!p.text && <FormattedText text={p.text} color={t.colors.text} linkColor={t.colors.primary} onLongPress={onLongPress} />}
        {!!p.linkUrl && <FormattedText text={p.linkUrl} color={t.colors.text} linkColor={t.colors.primary} onLongPress={onLongPress} />}
        <Row style={{ justifyContent: 'space-between' }}>
          {top.total > 0 ? (
            <Pressable onPress={onReactPill} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12, backgroundColor: t.colors.surfaceAlt }}>
              <Txt size="sm">{top.emojis.join('')}</Txt><Txt size="xs" muted>{compactCount(top.total)}</Txt>
            </Pressable>
          ) : <View />}
          <Txt size="xs" faint>{p.editedAt ? `${par('par.ch.edited')} · ` : ''}{shortDate(p.createdAt)} {clockTime(p.createdAt)}</Txt>
        </Row>
      </View>
    </Pressable>
  )
}

function Composer({ channelId, onPosted, compose }: { channelId: string; onPosted: () => void; compose?: string }) {
  const t = useTheme()
  const t7 = useT7()
  const par = useParT()
  const tr = useT()
  const [text, setText] = useState('')
  const [photo, setPhoto] = useState<{ uri: string; bytes: Uint8Array; mime: string } | null>(null)
  const [busy, setBusy] = useState(false)
  async function pick() {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 })
    if (r.canceled || !r.assets?.[0]) return
    try { const p = await preparePhoto(r.assets[0], 'standard'); setPhoto({ uri: p.uri, bytes: p.bytes, mime: p.mime }) } catch (e) { Alert.alert(tr('chat.failed'), errorMessage(e)) }
  }
  async function send() {
    const body = text.trim()
    if ((!body && !photo) || busy) return
    setBusy(true)
    try {
      const post = await channelsApi.post(channelId, body)
      if (photo) await channelsApi.setImage(channelId, post.id, photo.bytes, photo.mime)
      setText(''); setPhoto(null)
      onPosted()
    } catch (e) { Alert.alert(tr('chat.failed'), errorMessage(e, tr('common.tryAgainLater'))) } finally { setBusy(false) }
  }
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {photo && (
        <View style={{ paddingHorizontal: t.spacing.lg, paddingTop: 6 }}>
          <View style={{ width: 84, height: 84 }}>
            <Image source={{ uri: photo.uri }} style={{ width: 84, height: 84, borderRadius: 12 }} />
            <Pressable onPress={() => setPhoto(null)} accessibilityLabel={tr('common.cancel')} style={{ position: 'absolute', top: -6, right: -6, backgroundColor: t.colors.card, borderRadius: 12 }}><Ionicons name="close-circle" size={24} color={t.colors.textMuted} /></Pressable>
          </View>
        </View>
      )}
      <Row style={{ padding: 10, paddingHorizontal: t.spacing.md, alignItems: 'flex-end' }} gap={8}>
        <IconButton name="image-outline" label={par('par.ch.addPhoto')} onPress={pick} />
        <TextInput value={text} onChangeText={setText} placeholder={t7('t7.cs.writeUpdate')} placeholderTextColor={t.colors.textFaint} multiline maxLength={4000} autoFocus={compose === '1'}
          style={{ flex: 1, maxHeight: 140, minHeight: 42, borderRadius: 21, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: t.colors.surfaceAlt, color: t.colors.text, fontSize: 15 }} />
        <Pressable onPress={send} disabled={busy || (!text.trim() && !photo)} accessibilityRole="button" accessibilityLabel={par('par.send')}
          style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: t.colors.primary, alignItems: 'center', justifyContent: 'center', opacity: busy || (!text.trim() && !photo) ? 0.5 : 1 }}>
          {busy ? <ActivityIndicator color="#fff" /> : <Ionicons name="send" size={19} color="#fff" />}
        </Pressable>
      </Row>
    </KeyboardAvoidingView>
  )
}

/** 30 Dec (owner, WhatsApp "Channel admin invite"): an invite they accept (7 days), also sent to them as a chat message. */
function AddAdmin({ visible, channelId, channelName, onClose }: { visible: boolean; channelId: string; channelName: string; onClose: () => void }) {
  const t = useTheme()
  const ca = useCa30T()
  const [u, setU] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  async function add() {
    setBusy(true); setErr(null)
    try {
      const found = await usernameApi.find(u)
      const inv = await channelsApi.inviteAdmin(channelId, found.id)
      // The chat message carries the invite link; the app shows it as a "Channel admin invite" card.
      await useMessageStore.getState().sendDirect(found.id, adminInviteMessage(ca('ca30.chatLine', { channel: channelName }), inv.id)).catch(() => {})
      setU(''); onClose()
      Alert.alert(ca('ca30.sent', { name: found.displayName || `@${found.username}` }))
    } catch (e) { setErr(errorMessage(e)) } finally { setBusy(false) }
  }
  return (
    <KeyboardSheet visible={visible} onClose={onClose}>
      <Row><Txt weight="800" size="lg" style={{ flex: 1 }}>{ca('ca30.invite')}</Txt><IconButton name="close" onPress={onClose} /></Row>
      <Txt size="sm" muted>{ca('ca30.inviteHint')}</Txt>
      <Field placeholder="@username" value={u} onChangeText={setU} autoCapitalize="none" autoCorrect={false} />
      {err && <Txt size="sm" color={t.colors.danger}>{err}</Txt>}
      <Button title={ca('ca30.send')} onPress={add} loading={busy} disabled={u.trim().length < 3} />
    </KeyboardSheet>
  )
}
