import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useParT } from '../../core/i18n/extra/parity'
import { useAudioPlayer, setAudioModeAsync } from 'expo-audio'
import { unpackWaveform } from '../../features/chat/voiceWave'
import { useChatExtras } from '../../features/chat/chatExtras'
import { useMessageStore } from '../../features/chat/messageStore'
import { useFxhT } from '../../core/i18n/extra/fixesHome'
import { View, Pressable, Image, StatusBar, ActivityIndicator, Alert, PanResponder, Platform, Dimensions, FlatList, TextInput, KeyboardAvoidingView, ToastAndroid, Share, Animated , Text as RNText } from 'react-native'
import * as Sharing from 'expo-sharing'
import { Modal } from 'react-native'
import { MultiForwardPicker } from '../../features/chat/parityUi'
import { statusMenuKeys, type StatusMenuKey } from '../../features/status/statusMenuModel'
import { forwardStatus } from '../../features/status/statusForward'
import * as MediaLibrary from 'expo-media-library/legacy'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { VideoView, useVideoPlayer } from 'expo-video'
import { prepareVideoSound } from '../../features/media/videoSound'
import { useCallStore } from '../../core/calls/callStore'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Ionicons } from '@expo/vector-icons'
import { Txt } from '../../ui/components'
import { useScreenGuard } from '../../core/screenGuard'
import { statusApi, type StatusItemLikes } from '../../modules/status'
import type { OwnStatus, StatusItem } from '../../modules/types'
import { useContacts } from '../../hooks/useMe'
import { VerifiedMark, BADGE_SIZE } from '../../features/verified/VerifiedBadge'
import { useAuthStore } from '../../core/auth/authStore'
import { useT } from '../../core/i18n'
import { useStatusT } from '../../features/status/ui'
import { useDisplayName } from '../../features/chat/names'
import { useUiT } from '../../core/i18n/extra/ui'
import { useR8T } from '../../core/i18n/extra/round8more'
import { isMentioned, mentionLine } from '../../features/status/mentionsModel'
import { PhotoAvatar, PeerAvatar } from '../../ui/PhotoAvatar'
import { useMe } from '../../hooks/useMe'
import { useRStatusT } from '../../core/i18n/extra/r1116Status'
import { useStatusTime } from '../../features/status/statusTime'
import { useStatusLiked, toggleStatusLike } from '../../features/status/statusLikes'
import { viewerEntries, likeCount, canShareStatus, type ViewerRow as ViewerEntry } from '../../features/status/r1116Model'
import { canReshare, reshareTarget, createReshareGate } from '../../features/status/reshareModel'
import { currentAudience } from '../../features/status/statusPrivacy'
import { useSxT } from '../../core/i18n/extra/status1130'
import { errorMessage } from '../../shared/errors'
import { fromFeed, fromMine, groupByAuthor, firstUnseen, useStatusMedia, STILL_SECONDS, statusTextSizeFor, statusFontStyle, type AuthorStories, type StoryItem, type StatusBody } from '../../features/status/model'

const TICK_MS = 50
const FALLBACK_VIDEO_MS = 15_000

/**
 * Full-screen stories viewer. Opens on one author (`author` = userId or 'me') at their first unseen
 * story and plays through: 5 s for text/photos, the clip length for videos. Tap right/left = next/prev,
 * hold = pause (the header and reply bar fade away and a "Paused" pill shows), swipe left/right =
 * next/previous person, swipe down = close. Videos can be muted; the author sees views + likes and can
 * delete; viewers can like (heart), reply, and — when the author allows sharing — share or save.
 */
const STATUS_REACTIONS = ['😍', '😂', '😮', '😢', '👏', '🔥']

export default function StatusViewer() {
  const router = useRouter()
  const qc = useQueryClient()
  const tr = useT()
  const st = useStatusT()
  const me = useMe()
  useScreenGuard('status-viewer')
  // `statusId` (optional): open on that exact story, e.g. from a "mentioned you in their status" message.
  const { author, viewers: openViewers, statusId } = useLocalSearchParams<{ author: string; viewers?: string; statusId?: string }>()
  const r8 = useR8T()
  const myId = useAuthStore((s) => s.userId) ?? 'me'
  const { nameOf } = useContacts()
  const par = useParT()
  const sendDirect = useMessageStore((s) => s.sendDirect)
  const mutedStatus = useChatExtras((s) => s.mutedStatus)
  const toggleMuteStatus = useChatExtras((s) => s.toggleMuteStatus)
  const rs = useRStatusT()
  const when = useStatusTime()
  const [reply, setReply] = useState('')
  // Hold-to-pause (row 21): while the finger is down the story is clean (no header / reply bar) with a "Paused" pill.
  const [held, setHeld] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  // TC-253: reshare preview + one request at a time (repeated taps never make two).
  const [reshareOpen, setReshareOpen] = useState(false)
  const [resharing, setResharing] = useState(false)
  const [forwardOpen, setForwardOpen] = useState(false)
  const [reshareGate] = useState(() => createReshareGate())
  const sx = useSxT()
  const [replyFocus, setReplyFocus] = useState(false)
  // My own stories: keep the viewer list fresh while I'm looking at them.
  const mine = useQuery({ queryKey: ['status', 'mine'], queryFn: statusApi.mine, enabled: author === 'me', refetchInterval: author === 'me' ? 10_000 : false })
  const feed = useQuery({ queryKey: ['status', 'feed'], queryFn: () => statusApi.feed(100), enabled: author !== 'me' })

  // Snapshot the author order once: marking stories seen must not reshuffle people while watching.
  const [authors, setAuthors] = useState<AuthorStories[] | null>(null)
  const [pos, setPos] = useState<{ a: number; i: number }>({ a: 0, i: 0 })
  // Taken during render the first time the data is there (React's "adjust state" pattern).
  const snapshot: AuthorStories[] | null = authors ? null
    : author === 'me' ? (mine.data ? groupByAuthor(fromMine(mine.data, myId)) : null)
    : (feed.data ? groupByAuthor(fromFeed(feed.data)) : null)
  if (snapshot && snapshot.length > 0) {
    const a = author === 'me' ? 0 : Math.max(0, snapshot.findIndex((g) => g.authorId === author))
    const exact = statusId ? snapshot[a].items.findIndex((x) => x.id === statusId) : -1
    setAuthors(snapshot); setPos({ a, i: exact >= 0 ? exact : author === 'me' ? 0 : firstUnseen(snapshot[a].items) })
  }
  const nothingToShow = !!snapshot && snapshot.length === 0
  useEffect(() => { if (nothingToShow) router.back() }, [nothingToShow, router])

  const current: StoryItem | null = authors?.[pos.a]?.items[pos.i] ?? null
  const group = authors?.[pos.a] ?? null
  // Who viewed this story — live from the server list (the story snapshot above doesn't change while watching).
  const liveOwn = current?.own ? mine.data?.find((x) => x.id === current.id) : undefined
  // Who viewed + who liked (likes come from the like-enabled server's `views`; the old server has only `viewers`).
  const liveRows: ViewerEntry[] = viewerEntries(liveOwn)
  const liveViewers: string[] = liveRows.map((r) => r.id)
  const liveCount = Math.max(liveOwn?.viewCount ?? current?.viewCount ?? 0, liveViewers.length)
  const liveLikes = likeCount(liveOwn)
  // Others' statuses: my like (my latest tap, else the server's `liked` on the feed item).
  const serverLiked = current && !current.own ? (feed.data as StatusItemLikes[] | undefined)?.find((x) => x.id === current.id)?.liked : undefined
  const liked = useStatusLiked(current && !current.own ? current.id : null, serverLiked)
  const body: StatusBody | null = current?.body ?? null
  const kind = body?.kind ?? 'text'

  // ---- media ----
  const [retry, setRetry] = useState(0)
  const media = useStatusMedia(kind === 'text' ? null : body, retry)
  const videoUri = kind === 'video' ? media.uri : null
  const player = useVideoPlayer(videoUri ? { uri: videoUri } : null, (p) => { p.loop = false })
  const [muted, setMuted] = useState(false)
  useEffect(() => { setPlayerMuted(player, muted) }, [muted, player])

  // ---- playback clock ----
  const [paused, setPaused] = useState(false)
  const [viewersOpen, setViewersOpen] = useState(false)
  const openedFromList = useRef(false)
  // Opened from "N views" in the status list → go straight to the viewer list.
  useEffect(() => {
    if (openViewers === '1' && current?.own && !openedFromList.current) { openedFromList.current = true; setPaused(true); setViewersOpen(true) }
  }, [openViewers, current?.own])
  const [progress, setProgress] = useState(0)
  const [videoReady, setVideoReady] = useState(false)
  const elapsed = useRef(0)
  const ready = kind === 'text' || (kind === 'image' || kind === 'voice' ? !!media.uri : videoReady)
  const voicePlayer = useAudioPlayer(kind === 'voice' && media.uri ? media.uri : null)

  const close = useCallback(() => { qc.invalidateQueries({ queryKey: ['status'] }); router.back() }, [qc, router])

  // Stories marked seen while watching (the snapshot itself is never mutated).
  const seen = useRef(new Set<string>())
  const unseenIndex = useCallback((items: StoryItem[]) => {
    const i = items.findIndex((x) => !x.viewed && !seen.current.has(x.id))
    return i < 0 ? 0 : i
  }, [])

  const go = useCallback((dir: 1 | -1) => {
    if (!authors) return
    const p = pos
    const g = authors[p.a]
    if (!g) return
    const ni = p.i + dir
    if (ni >= 0 && ni < g.items.length) { setPos({ a: p.a, i: ni }); return }
    const na = p.a + dir
    if (na < 0) { setPos({ a: p.a, i: 0 }); return }
    if (na >= authors.length) { setTimeout(close, 0); return }
    setPos({ a: na, i: dir === 1 ? unseenIndex(authors[na].items) : authors[na].items.length - 1 })
  }, [authors, close, pos, unseenIndex])

  const goAuthor = useCallback((dir: 1 | -1) => {
    if (!authors) return
    const na = pos.a + dir
    if (na < 0) { setPos({ a: 0, i: 0 }); return }
    if (na >= authors.length) { setTimeout(close, 0); return }
    setPos({ a: na, i: unseenIndex(authors[na].items) })
  }, [authors, close, pos, unseenIndex])

  // Reset the clock on every story (during render, keyed on the story), then mark it seen.
  const storyId = current?.id ?? null
  const [clockFor, setClockFor] = useState<string | null>(storyId)
  if (clockFor !== storyId) { setClockFor(storyId); setProgress(0); setVideoReady(false); setPaused(false); setHeld(false) }
  useEffect(() => {
    elapsed.current = 0
    if (!current || current.own || current.viewed || seen.current.has(current.id)) return
    seen.current.add(current.id)
    statusApi.view(current.id).then(() => {
      qc.setQueryData<StatusItem[]>(['status', 'feed'], (old) => old?.map((s) => (s.id === current.id ? { ...s, viewed: true } : s)))
    }).catch(() => {})
  }, [current?.id])

  // Video: start when ready, advance at the end.
  useEffect(() => {
    if (kind !== 'video' || !videoUri) return
    const onStatus = player.addListener('statusChange', ({ status }) => {
      if (status === 'readyToPlay') {
        setVideoReady(true)
        // Published status videos play with their sound (TC-151 F): media audio mode + focus first (not in a call).
        void prepareVideoSound(player, useCallStore.getState().phase).finally(() => { if (!paused) { try { player.play() } catch { /* released */ } } })
      }
      if (status === 'error') setVideoReady(false)
    })
    const onEnd = player.addListener('playToEnd', () => go(1))
    // Already loaded (no statusChange coming): start on the next tick.
    const h = setTimeout(() => { if (player.status === 'readyToPlay') { setVideoReady(true); void prepareVideoSound(player, useCallStore.getState().phase).finally(() => { try { player.play() } catch { /* released */ } }) } }, 0)
    return () => { clearTimeout(h); onStatus.remove(); onEnd.remove() }
  }, [player, videoUri, kind])

  useEffect(() => {
    if (kind !== 'video') return
    if (paused) player.pause(); else if (videoReady) player.play()
  }, [paused, videoReady, kind, player])

  // Voice status: play from the start with the story, follow pause/resume.
  useEffect(() => {
    if (kind !== 'voice' || !media.uri) return
    if (paused) { voicePlayer.pause(); return }
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {}).finally(() => voicePlayer.play())
  }, [kind, media.uri, paused, voicePlayer])
  useEffect(() => { if (kind === 'voice') { try { voicePlayer.seekTo(0) } catch { /* not loaded yet */ } } }, [current?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!current || !ready || paused) return
    const id = setInterval(() => {
      if (kind === 'video') {
        const d = (player.duration || 0) * 1000 || (body?.durationMs ?? FALLBACK_VIDEO_MS)
        setProgress(Math.min(1, ((player.currentTime || 0) * 1000) / Math.max(1, d)))
        return
      }
      elapsed.current += TICK_MS
      const total = kind === 'voice' ? Math.min(30_000, body?.durationMs ?? STILL_SECONDS * 1000) + 400 : STILL_SECONDS * 1000
      if (elapsed.current >= total) { clearInterval(id); go(1) } else setProgress(elapsed.current / total)
    }, TICK_MS)
    return () => clearInterval(id)
  }, [current?.id, ready, paused, kind, go])

  // ---- gestures: swipe down closes, horizontal swipe changes person ----
  const closeRef = useRef(close)
  const swipeUpRef = useRef(() => {})
  const goAuthorRef = useRef(goAuthor)
  // eslint-disable-next-line react-hooks/refs -- the refs are read only inside gesture callbacks, never during render
  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 24 || Math.abs(g.dx) > 36,
    onPanResponderGrant: () => setPaused(true),
    onPanResponderRelease: (_, g) => {
      setPaused(false)
      if (g.dy > 90 && Math.abs(g.dx) < 80) { closeRef.current(); return }
      // Swipe up on my own story = who viewed it (WhatsApp gesture).
      if (g.dy < -70 && Math.abs(g.dx) < 80) { swipeUpRef.current(); return }
      if (g.dx < -60) goAuthorRef.current(1)
      else if (g.dx > 60) goAuthorRef.current(-1)
    },
    onPanResponderTerminate: () => setPaused(false)
  }), [])
  // Latest handlers for the gesture callbacks (updated after each render, not during it).
  useEffect(() => {
    closeRef.current = close
    swipeUpRef.current = () => { if (current?.own) { setPaused(true); setViewersOpen(true); void mine.refetch() } }
    goAuthorRef.current = goAuthor
  })

  /** Reply or react to someone's status: a private message to them that quotes the status (WhatsApp). */
  async function sendStatusReply(text: string) {
    const value = text.trim()
    if (!value || !current || current.own) return
    const quoted = body?.kind === 'text' ? (body.text ?? '') : kind === 'video' ? st('statusx.videoLabel') : kind === 'voice' ? par('par.vs.label') : st('statusx.photoLabel')
    setReply(''); setReplyFocus(false)
    try {
      await sendDirect(current.authorId, value, { replyTo: { id: `status:${current.id}`, text: `${par('par.st.status')} · ${quoted}`.slice(0, 120), author: nameOf(current.authorId) } })
      if (Platform.OS === 'android') ToastAndroid.show(par('par.st.replied'), ToastAndroid.SHORT)
    } catch (e) { Alert.alert(par('par.st.reply'), e instanceof Error ? e.message : '') }
    setPaused(false)
  }

  // 5 Dec (owner, WhatsApp): ⋮ on a status → Forward, Save, Share to Facebook, Share to Instagram, Delete (own).
  const menuIcons: Record<StatusMenuKey, React.ComponentProps<typeof Ionicons>['name']> = { forward: 'arrow-redo-outline', save: 'download-outline', facebook: 'logo-facebook', instagram: 'logo-instagram', delete: 'trash-outline' }
  const menuLabels: Record<StatusMenuKey, string> = { forward: sx('sx.menu.forward'), save: rs('rstatus.save'), facebook: sx('sx.menu.facebook'), instagram: sx('sx.menu.instagram'), delete: st('statusx.delete') }
  const menuActions: Record<StatusMenuKey, () => void> = {
    forward: () => { setPaused(true); setForwardOpen(true) },
    save: () => { if (media.uri) void saveStatus(media.uri, rs('rstatus.saved'), rs('rstatus.saveFailed')) },
    facebook: () => { if (media.uri) void shareStatusTo(media.uri, body?.mimeType, sx('sx.menu.facebook')) },
    instagram: () => { if (media.uri) void shareStatusTo(media.uri, body?.mimeType, sx('sx.menu.instagram')) },
    delete: () => confirmDelete(),
  }
  const shareItems = current ? statusMenuKeys({ own: current.own, kind, hasMedia: !!media.uri, hasText: !!body?.text, sharingAllowed: canShareStatus(body, current.own) })
    .map((k) => ({ key: k, icon: menuIcons[k], label: menuLabels[k], onPress: menuActions[k] })) : []

  async function confirmReshare() {
    if (!current) return
    const target = reshareTarget(current)
    setResharing(true)
    try {
      const r = await reshareGate.run(() => statusApi.reshare(target, currentAudience()))
      if (r === undefined) return
      void qc.invalidateQueries({ queryKey: ['status', 'mine'] })
      setReshareOpen(false); setPaused(false)
      if (Platform.OS === 'android') ToastAndroid.show(sx('sx.rs.done'), ToastAndroid.SHORT); else Alert.alert(sx('sx.rs.done'))
    } catch (e) {
      Alert.alert(sx('sx.rs.failed'), errorMessage(e))
    } finally { setResharing(false) }
  }

  function confirmDelete() {
    // 30 Dec: needs only the status on screen (it used to give up silently when the story list wasn't ready).
    if (!current) return
    setPaused(true)
    Alert.alert(st('statusx.delete'), st('statusx.deleteConfirm'), [
      { text: tr('common.cancel'), style: 'cancel', onPress: () => setPaused(false) },
      { text: tr('common.delete'), style: 'destructive', onPress: async () => {
        try {
          await statusApi.remove(current.id)
          qc.setQueryData<OwnStatus[]>(['status', 'mine'], (old) => old?.filter((s) => s.id !== current.id))
          const next = (authors ?? []).map((g) => ({ ...g, items: g.items.filter((s) => s.id !== current.id) })).filter((g) => g.items.length > 0)
          if (next.length === 0) { close(); return }
          setAuthors(next)
          setPos((p) => ({ a: Math.min(p.a, next.length - 1), i: Math.min(p.i, next[Math.min(p.a, next.length - 1)].items.length - 1) }))
          setPaused(false)
        } catch (e) { setPaused(false); Alert.alert(st('statusx.delete'), errorMessage(e, tr('common.tryAgainLater'))) }
      } }
    ])
  }

  const { width } = Dimensions.get('window')
  const topPad = Platform.OS === 'ios' ? 50 : 30

  if (!authors || !current || !group) {
    return <View style={{ flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }}><StatusBar hidden /><ActivityIndicator color="#fff" /></View>
  }

  return (
    <View style={{ flex: 1, backgroundColor: kind === 'text' || kind === 'voice' ? (body?.bg ?? (kind === 'voice' ? '#7C3AED' : '#4F6BFF')) : '#000' }} {...pan.panHandlers}>
      <StatusBar hidden />

      {/* content */}
      <View style={{ flex: 1 }}>
        {kind === 'text' && (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 }}>
            {/* TC-159: sized by characters AND line breaks; never clipped — shrinks further if a phone's screen is small. */}
            <RNText adjustsFontSizeToFit minimumFontScale={0.5} numberOfLines={60}
              style={{ color: '#fff', ...statusFontStyle(body?.font), ...statusTextSizeFor(body?.text ?? ''), textAlign: body?.align ?? 'center', alignSelf: 'stretch' }}>{body?.text ?? ''}</RNText>
          </View>
        )}
        {kind === 'voice' && (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 22, paddingHorizontal: 28 }}>
            <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="mic" size={46} color="#fff" /></View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 70 }}>
              {(unpackWaveform(body?.wave) ?? Array.from({ length: 28 }, () => 0.35)).map((l, i) => <View key={i} style={{ width: 5, height: Math.round(8 + l * 60), borderRadius: 3, backgroundColor: i / 28 <= progress ? '#fff' : 'rgba(255,255,255,0.45)' }} />)}
            </View>
            {!!body?.text && <Txt color="#fff" weight="700" style={{ textAlign: 'center' }}>{body.text}</Txt>}
          </View>
        )}
        {kind === 'image' && media.uri && <Image key={media.uri} source={{ uri: media.uri }} style={{ flex: 1, width }} resizeMode="contain" />}
        {kind === 'video' && videoUri && <VideoView player={player} style={{ flex: 1 }} contentFit="contain" nativeControls={false} />}
        {kind !== 'text' && media.loading && (
          <View style={{ ...absFill, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <ActivityIndicator color="#fff" size="large" />
            <Txt color="rgba(255,255,255,0.8)" size="sm">{st('statusx.loadingMedia')}</Txt>
          </View>
        )}
        {kind === 'video' && !media.loading && !media.error && !videoReady && (
          <View style={{ ...absFill, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color="#fff" size="large" /></View>
        )}

        {/* tap zones */}
        <View style={{ ...absFill, flexDirection: 'row' }}>
          <Pressable style={{ flex: 3 }} onPress={() => go(-1)} onLongPress={() => { setHeld(true); setPaused(true) }} onPressOut={() => { setHeld(false); setPaused(false) }} delayLongPress={180} />
          <Pressable style={{ flex: 7 }} onPress={() => go(1)} onLongPress={() => { setHeld(true); setPaused(true) }} onPressOut={() => { setHeld(false); setPaused(false) }} delayLongPress={180} />
        </View>
        {/* Retry sits ABOVE the tap zones (it used to be underneath them, so tapping it just skipped ahead). */}
        {kind !== 'text' && media.error && (
          <View style={{ ...absFill, alignItems: 'center', justifyContent: 'center' }} pointerEvents="box-none">
            <Pressable onPress={() => setRetry((n) => n + 1)} accessibilityRole="button" accessibilityLabel={st('statusx.retry')}
              style={({ pressed }) => [{ alignItems: 'center', gap: 8, padding: 20, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.45)' }, pressed && { opacity: 0.7 }]}>
              <Ionicons name="cloud-offline-outline" size={44} color="rgba(255,255,255,0.8)" />
              <Txt color="#fff" weight="700">{st('statusx.mediaFailed')}</Txt>
              <Txt color="rgba(255,255,255,0.8)" size="sm">{st('statusx.retry')}</Txt>
            </Pressable>
          </View>
        )}
      </View>

      {/* top: progress bars + header (gradient scrim) */}
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, paddingTop: topPad, paddingHorizontal: 10, paddingBottom: 24, backgroundColor: 'rgba(0,0,0,0.25)' }} pointerEvents="box-none">
        <View style={{ flexDirection: 'row', gap: 4 }}>
          {group.items.map((it, idx) => (
            <View key={it.id} style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)', overflow: 'hidden' }}>
              <View style={{ height: 3, backgroundColor: '#fff', width: idx < pos.i ? '100%' : idx === pos.i ? `${Math.round(progress * 100)}%` : '0%' }} />
            </View>
          ))}
        </View>
        <View collapsable={false} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10, opacity: held ? 0 : 1 }} pointerEvents={held ? 'none' : 'box-none'}>
          <Pressable onPress={close} hitSlop={10}><Ionicons name="close" size={26} color="#fff" /></Pressable>
          {current.own
            ? <PhotoAvatar name={me.data?.displayName || st('statusx.you')} id={current.authorId} size={36} avatarUpdatedAt={me.data?.avatarUpdatedAt} />
            : <PeerAvatar name={nameOf(current.authorId)} id={current.authorId} size={36} />}
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Txt color="#fff" weight="700" numberOfLines={1} style={{ flexShrink: 1 }}>{current.own ? st('statusx.you') : nameOf(current.authorId)}</Txt>
              {!current.own && <VerifiedMark userId={current.authorId} size={BADGE_SIZE.status} />}
            </View>
            <Txt color="rgba(255,255,255,0.8)" size="xs">{when(current.createdAt)}</Txt>
            {/* 5 Dec (owner): a reshare shows only that it is a reshare — never the original poster's name or number. */}
            {!!current.reshare && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 3 }} accessibilityLabel={sx('sx.rs.badge')}>
                <Ionicons name="repeat" size={13} color="#fff" />
                <Txt color="#fff" size="xs" weight="700" numberOfLines={1}>{sx('sx.rs.badge')}</Txt>
              </View>
            )}
          </View>
          {kind === 'video' && (
            <Pressable onPress={() => setMuted((m) => !m)} hitSlop={10} accessibilityLabel={st(muted ? 'statusx.unmute' : 'statusx.mute')}>
              <Ionicons name={muted ? 'volume-mute' : 'volume-high'} size={22} color="#fff" />
            </Pressable>
          )}
          {(
            <Pressable onPress={() => { setPaused(true); setMenuOpen(true) }} hitSlop={10} accessibilityRole="button" accessibilityLabel={rs('rstatus.menu')}>
              <Ionicons name="ellipsis-vertical" size={22} color="#fff" />
            </Pressable>
          )}
        </View>
        {/* Paused: a clear pill under the progress bars (holding, menus, typing a reply). */}
        {paused && !viewersOpen && !menuOpen && (
          <View pointerEvents="none" style={{ position: 'absolute', top: topPad + 14, left: 0, right: 0, alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.55)' }} accessibilityLiveRegion="polite">
              <Ionicons name="pause" size={14} color="#fff" />
              <Txt size="sm" weight="800" color="#fff">{rs('rstatus.paused')}</Txt>
            </View>
          </View>
        )}
      </View>

      {/* Status mentions: "You were mentioned" for me, the @names for everyone. */}
      {!!body?.mentions?.length && (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: topPad + 64, alignItems: 'center', gap: 6 }}>
          {isMentioned(body.mentions, myId) && !current.own && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.92)', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 5 }}>
              <Ionicons name="at" size={14} color="#0F172A" />
              <Txt size="xs" weight="800" color="#0F172A">{r8('r8.sm.youMentioned')}</Txt>
            </View>
          )}
          <Txt size="sm" weight="700" color="#fff" numberOfLines={1} style={{ paddingHorizontal: 24, textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 6 }}>
            {mentionLine(body.mentions.map((id) => (id === myId ? st('statusx.you') : nameOf(id))))}
          </Txt>
        </View>
      )}

      {/* bottom: caption + own view count */}
      {!held && ((kind !== 'text' && body?.text) || current.own) ? (
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: current.own ? 0 : 74, paddingHorizontal: 18, paddingTop: 18, paddingBottom: Platform.OS === 'ios' ? 36 : 22, backgroundColor: 'rgba(0,0,0,0.35)', gap: 8 }} pointerEvents="box-none">
          {kind !== 'text' && !!body?.text && <Txt color="#fff" style={{ textAlign: 'center' }} numberOfLines={4}>{body.text}</Txt>}
          {current.own && (
            // Tap the count to see who viewed (the story pauses meanwhile).
            <Pressable onPress={() => { setPaused(true); setViewersOpen(true); void mine.refetch() }} accessibilityRole="button" hitSlop={12}
              style={{ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 18, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.18)' }}>
              <Ionicons name="eye" size={18} color="#fff" />
              <Txt color="#fff" weight="700">{liveCount > 0 ? `${liveCount} ${st('statusx.views')}` : st('statusx.noViews')}</Txt>
              {liveLikes > 0 && <><Ionicons name="heart" size={16} color="#F87171" /><Txt color="#fff" weight="700">{liveLikes}</Txt></>}
              <Ionicons name="chevron-up" size={16} color="#fff" />
            </Pressable>
          )}
        </View>
      ) : null}

      {/* Others' statuses: quick reactions + reply. Both go to your private chat with them, quoting the status. */}
      {!current.own && !held && (
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ position: 'absolute', left: 0, right: 0, bottom: 0 }} pointerEvents="box-none">
          <View style={{ paddingHorizontal: 12, paddingTop: 10, paddingBottom: Platform.OS === 'ios' ? 30 : 14, gap: 10, backgroundColor: replyFocus ? 'rgba(0,0,0,0.6)' : 'transparent' }}>
            {replyFocus && (
              <View style={{ flexDirection: 'row', justifyContent: 'space-around' }}>
                {STATUS_REACTIONS.map((e) => (
                  <Pressable key={e} onPress={() => { void sendStatusReply(e) }} accessibilityRole="button" accessibilityLabel={e} hitSlop={6}><Txt style={{ fontSize: 30 }}>{e}</Txt></Pressable>
                ))}
              </View>
            )}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <TextInput value={reply} onChangeText={setReply} placeholder={par('par.st.reply')} placeholderTextColor="rgba(255,255,255,0.75)"
                onFocus={() => { setReplyFocus(true); setPaused(true) }} onBlur={() => { setReplyFocus(false); if (!reply.trim()) setPaused(false) }}
                accessibilityLabel={par('par.st.reply')} returnKeyType="send" onSubmitEditing={() => { void sendStatusReply(reply) }}
                style={{ flex: 1, color: '#fff', fontSize: 15, borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)', borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10 }} />
              {/* 5 Dec (owner mockup): Reshare sits next to Reply (only when the author allows sharing). */}
              {!reply.trim() && canReshare(current, myId) && (
                <Pressable onPress={() => { setPaused(true); setReshareOpen(true) }} accessibilityRole="button" accessibilityLabel={sx('sx.rs.reshare')}
                  style={({ pressed }) => [{ width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, borderColor: '#A78BFA', backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.7 }]}>
                  <Ionicons name="repeat" size={22} color="#fff" />
                </Pressable>
              )}
              {reply.trim() ? (
                <Pressable onPress={() => { void sendStatusReply(reply) }} accessibilityRole="button" accessibilityLabel={par('par.send')} style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="send" size={20} color="#111" />
                </Pressable>
              ) : (
                // Like (WhatsApp): the author sees a heart next to your name in "Viewed by" and gets "X liked your status".
                <LikeButton liked={liked} label={rs(liked ? 'rstatus.unlike' : 'rstatus.like')} onPress={() => {
                  void toggleStatusLike(current.id, current.own, serverLiked).then((r) => {
                    if (r !== 'ok' && Platform.OS === 'android') ToastAndroid.show(rs('rstatus.likeFailed'), ToastAndroid.SHORT)
                  })
                }} />
              )}
            </View>
          </View>
        </KeyboardAvoidingView>
      )}
      {reshareOpen && (
        <ResharePreview kind={kind} body={body} mediaUri={media.uri}
          busy={resharing} onCancel={() => { setReshareOpen(false); setPaused(false) }} onConfirm={() => { void confirmReshare() }} />
      )}
      <ViewersSheet visible={viewersOpen} rows={liveRows} count={liveCount} likes={liveLikes} loading={mine.isFetching} onClose={() => { setViewersOpen(false); setPaused(false) }} />
      {current.own && (
        <OthersMenu visible={menuOpen} title={st('statusx.you')} onClose={() => { setMenuOpen(false); setPaused(false) }} items={shareItems} />
      )}
      <MultiForwardPicker visible={forwardOpen} limit={5} onClose={() => { setForwardOpen(false); setPaused(false) }} onSend={(targets) => {
        setForwardOpen(false); setPaused(false)
        void forwardStatus(body, kind, media.uri, targets).then(({ failed }) => {
          const msg = failed > 0 ? sx('sx.fw.failed').replace('{n}', String(failed)) : sx('sx.fw.done')
          if (Platform.OS === 'android') ToastAndroid.show(msg, ToastAndroid.SHORT); else Alert.alert(msg)
        }).catch(() => Alert.alert(sx('sx.fw.failed').replace('{n}', String(targets.length))))
      }} />
      {!current.own && (
        <OthersMenu visible={menuOpen} title={nameOf(current.authorId)} onClose={() => { setMenuOpen(false); setPaused(false) }}
          items={[
            { key: 'mute', icon: mutedStatus.includes(current.authorId) ? 'notifications-outline' : 'notifications-off-outline', label: par(mutedStatus.includes(current.authorId) ? 'par.st.unmute' : 'par.st.mute'), onPress: () => toggleMuteStatus(current.authorId) },
            ...(canReshare(current, myId) ? [{ key: 'reshare', icon: 'repeat' as const, label: sx('sx.rs.title'), onPress: () => { setPaused(true); setReshareOpen(true) } }] : []),
            // "Allow sharing" (row 36): Forward / Save / Share only when the author allowed it.
            ...shareItems,
            ...(canShareStatus(body, current.own) && kind === 'text' && body?.text ? [{ key: 'share', icon: 'share-social-outline' as const, label: rs('rstatus.share'), onPress: () => { void shareStatus(body, kind, media.uri) } }] : [])
          ]}
          note={canShareStatus(body, current.own) ? undefined : rs('rstatus.shareOff')} />
      )}
    </View>
  )
}

/**
 * Who viewed my story (and who liked it — a red heart, likers first). Drawn in the screen's own tree (not a
 * separate Modal window) so it always appears over the story on Android, and it captures touches so the
 * story's swipe gestures don't fire underneath.
 */
function ViewersSheet({ visible, rows, count, likes, loading, onClose }: { visible: boolean; rows: ViewerEntry[]; count: number; likes: number; loading: boolean; onClose: () => void }) {
  const u = useUiT()
  const fx = useFxhT()
  const rs = useRStatusT()
  if (!visible) return null
  const total = Math.max(count, rows.length)
  return (
    <View style={{ ...absFill, zIndex: 50, elevation: 50 }} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' }} accessibilityRole="button" accessibilityLabel={fx('fxh.close')} />
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '70%', backgroundColor: '#141A33', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 10, paddingBottom: Platform.OS === 'ios' ? 34 : 24 }}>
        <View style={{ alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: '#6B7399', marginBottom: 12 }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, marginBottom: 8 }}>
          <Ionicons name="eye" size={18} color="#F4F6FF" />
          <Txt color="#F4F6FF" weight="800" size="lg" style={{ flex: 1 }}>{u('ui.viewedBy')} · {total}</Txt>
          {likes > 0 && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }} accessibilityLabel={rs('rstatus.likedCount').replace('{n}', String(likes))}>
              <Ionicons name="heart" size={16} color="#F87171" />
              <Txt color="#F4F6FF" weight="700">{likes}</Txt>
            </View>
          )}
          {loading && <ActivityIndicator color="#9AA3C7" size="small" />}
          <Pressable onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel={fx('fxh.close')}><Ionicons name="close" size={22} color="#F4F6FF" /></Pressable>
        </View>
        {rows.length === 0
          ? <Txt color="#9AA3C7" style={{ paddingHorizontal: 20, paddingVertical: 16 }}>{total > 0 ? `${total} · ${u('ui.viewedBy')}` : u('ui.noViewsYet')}</Txt>
          : <FlatList data={rows} keyExtractor={(r) => r.id} renderItem={({ item }) => <ViewerRow row={item} />} />}
      </View>
    </View>
  )
}

function ViewerRow({ row }: { row: ViewerEntry }) {
  const name = useDisplayName(row.id)
  const rs = useRStatusT()
  const when = useStatusTime()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 10 }}>
      <View collapsable={false}>
        <PeerAvatar name={name} id={row.id} size={40} />
        {row.liked && (
          <View style={{ position: 'absolute', right: -3, bottom: -3, width: 20, height: 20, borderRadius: 10, backgroundColor: '#141A33', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="heart" size={14} color="#F87171" />
          </View>
        )}
      </View>
      <View style={{ flex: 1 }}>
        <Txt color="#F4F6FF" weight="600" numberOfLines={1}>{name}</Txt>
        {!!row.viewedAt && <Txt color="#9AA3C7" size="xs">{when(row.viewedAt)}</Txt>}
      </View>
      {row.liked && <Ionicons name="heart" size={18} color="#F87171" accessibilityLabel={rs('rstatus.liked')} />}
    </View>
  )
}

/** The heart next to the reply box: pops when tapped, red when liked. */
function LikeButton({ liked, label, onPress }: { liked: boolean; label: string; onPress: () => void }) {
  const [scale] = useState(() => new Animated.Value(1))
  const tap = () => {
    scale.setValue(0.7)
    Animated.spring(scale, { toValue: 1, friction: 3, tension: 160, useNativeDriver: true }).start()
    onPress()
  }
  return (
    <Pressable onPress={tap} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: liked }} hitSlop={6}
      style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: liked ? 'rgba(239,68,68,0.18)' : 'transparent' }}>
      <Animated.View style={{ transform: [{ scale }] }}>
        <Ionicons name={liked ? 'heart' : 'heart-outline'} size={28} color={liked ? '#EF4444' : '#fff'} />
      </Animated.View>
    </Pressable>
  )
}

type MenuItem = { key: string; icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }

/** ⋮ on someone else's status: Mute, and Share / Save when the author allows sharing (in-tree, so it's above the story). */
function OthersMenu({ visible, title, items, note, onClose }: { visible: boolean; title: string; items: MenuItem[]; note?: string; onClose: () => void }) {
  const fx = useFxhT()
  if (!visible) return null
  return (
    <View style={{ ...absFill, zIndex: 60, elevation: 60 }} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)' }} accessibilityRole="button" accessibilityLabel={fx('fxh.close')} />
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: '#141A33', borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 10, paddingBottom: Platform.OS === 'ios' ? 34 : 24 }}>
        <View style={{ alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: '#6B7399', marginBottom: 10 }} />
        <Txt color="#F4F6FF" weight="800" size="lg" numberOfLines={1} style={{ paddingHorizontal: 20, marginBottom: 6 }}>{title}</Txt>
        {items.map((it) => (
          // 30 Dec (owner: "Delete … button itself is not working, nothing happens"): the menu closes first and the action
          // (e.g. the "Delete status?" confirmation) opens a moment later - opened in the same instant it could be lost.
          <Pressable key={it.key} onPress={() => { onClose(); setTimeout(it.onPress, 250) }} accessibilityRole="menuitem"
            style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 14 }, pressed && { backgroundColor: 'rgba(255,255,255,0.06)' }]}>
            <Ionicons name={it.icon} size={22} color="#F4F6FF" />
            <Txt color="#F4F6FF" weight="600">{it.label}</Txt>
          </Pressable>
        ))}
        {!!note && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, paddingTop: 8 }}>
            <Ionicons name="lock-closed-outline" size={14} color="#9AA3C7" />
            <Txt color="#9AA3C7" size="xs" style={{ flex: 1 }}>{note}</Txt>
          </View>
        )}
      </View>
    </View>
  )
}

/**
 * TC-253 preview before resharing: the content exactly as it will show, the original author, where it goes and
 * who can see it. Drawn in the screen's own tree (over the story) and it captures touches.
 */
function ResharePreview({ kind, body, mediaUri, busy, onCancel, onConfirm }: {
  kind: string; body: StatusBody | null; mediaUri: string | null; busy: boolean; onCancel: () => void; onConfirm: () => void
}) {
  const sx = useSxT()
  const size = statusTextSizeFor(body?.text ?? '')
  // 5 Dec (owner: "Cancel is not working"): its own window on top of everything (the status screen's swipe
  // handler and menus can't take the tap), the back button cancels, and Cancel works even while sending.
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onCancel} statusBarTranslucent>
      <View style={{ flex: 1 }}>
      <Pressable onPress={onCancel} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' }} accessibilityRole="button" accessibilityLabel={sx('sx.rs.cancel')} />
      <View style={{ backgroundColor: '#141A33', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: Platform.OS === 'ios' ? 36 : 26, gap: 14 }}>
        <Txt color="#F4F6FF" weight="800" size="lg">{sx('sx.rs.title')}</Txt>
        <View style={{ height: 220, borderRadius: 18, overflow: 'hidden', backgroundColor: kind === 'text' ? (body?.bg ?? '#7C3AED') : '#000', alignItems: 'center', justifyContent: 'center' }}>
          {kind === 'text' ? (
            <RNText numberOfLines={6} adjustsFontSizeToFit minimumFontScale={0.5} style={{ color: '#fff', fontWeight: '700', textAlign: 'center', paddingHorizontal: 18, fontSize: Math.min(26, size.fontSize), lineHeight: Math.min(32, size.lineHeight) }}>{body?.text ?? ''}</RNText>
          ) : kind === 'image' && mediaUri ? (
            <Image source={{ uri: mediaUri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
          ) : (
            <View style={{ alignItems: 'center', gap: 8 }}>
              <Ionicons name={kind === 'video' ? 'videocam' : kind === 'voice' ? 'mic' : 'image'} size={40} color="#fff" />
              {!!body?.text && <Txt color="#fff" numberOfLines={2} style={{ textAlign: 'center', paddingHorizontal: 16 }}>{body.text}</Txt>}
            </View>
          )}
        </View>
        <Txt color="#9AA3C7" size="sm">{sx('sx.rs.noteNoName')}</Txt>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Pressable onPress={onCancel} accessibilityRole="button" style={({ pressed }) => [{ flex: 1, height: 48, borderRadius: 24, borderWidth: 1, borderColor: '#6B7399', alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.6 }]}>
            <Txt color="#F4F6FF" weight="700">{sx('sx.rs.cancel')}</Txt>
          </Pressable>
          <Pressable onPress={onConfirm} disabled={busy} accessibilityRole="button" style={{ flex: 1, height: 48, borderRadius: 24, backgroundColor: '#8B5CF6', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, opacity: busy ? 0.8 : 1 }}>
            {busy ? <ActivityIndicator color="#fff" /> : <Ionicons name="repeat" size={18} color="#fff" />}
            <Txt color="#fff" weight="800">{sx('sx.rs.confirm')}</Txt>
          </Pressable>
        </View>
      </View>
      </View>
    </Modal>
  )
}

/** Share to Facebook / Instagram: the phone's share sheet with the photo or video ready (Android can't hand a file
 *  straight into those apps without a Meta app ID), titled with the app the user chose. */
async function shareStatusTo(uri: string, mime: string | undefined, title: string): Promise<void> {
  try { if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { ...(mime ? { mimeType: mime } : {}), dialogTitle: title }) } catch { /* closed */ }
}

/** System share sheet: the decrypted photo/video/voice file, or the text of a text status. */
async function shareStatus(body: StatusBody | null, kind: string, uri: string | null): Promise<void> {
  try {
    if (kind === 'text') { if (body?.text) await Share.share({ message: body.text }); return }
    if (uri && (await Sharing.isAvailableAsync())) await Sharing.shareAsync(uri, body?.mimeType ? { mimeType: body.mimeType } : undefined)
  } catch { /* the user closed the sheet */ }
}

/** Save a photo/video status to the phone's gallery (asks for the "add photos" permission only). */
async function saveStatus(uri: string, done: string, failed: string): Promise<void> {
  try {
    const p = await MediaLibrary.requestPermissionsAsync(true)
    if (!p.granted) throw new Error('denied')
    await MediaLibrary.saveToLibraryAsync(uri)
    if (Platform.OS === 'android') ToastAndroid.show(done, ToastAndroid.SHORT); else Alert.alert(done)
  } catch {
    if (Platform.OS === 'android') ToastAndroid.show(failed, ToastAndroid.SHORT); else Alert.alert(failed)
  }
}

const absFill = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 }

/** expo-video's player is configured by assignment; kept out of the component so it isn't seen as mutating hook state. */
function setPlayerMuted(player: { muted: boolean }, muted: boolean) { player.muted = muted }
