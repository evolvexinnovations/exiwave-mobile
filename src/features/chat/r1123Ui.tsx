// UI for the 23 Nov 2026 tester round (Chat): reply bar with media/file previews, status-reply quote, disappearing
// timer lines, chat lock toggle and the group Message info lists. Pure decisions live in r1123Model.ts.
import { useR5T } from '../../core/i18n/extra/r1205'
import { useMemo } from 'react'
import { View, Pressable, Image, Alert, Platform, ToastAndroid } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { useQuery } from '@tanstack/react-query'
import { useVideoPlayer, VideoView } from 'expo-video'
import { Txt, Row, IconButton } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useRChat23T, type RChat23Key } from '../../core/i18n/extra/r1123Chat'
import { useTransferMedia } from './attachments'
import { useC30T } from '../../core/i18n/extra/chat1130'
import { useLocale } from '../../core/i18n'
import { dmLineKey, lineDateTime } from './disappearModel'
import { useChatPrefs } from './chatPrefs'
import type { ChatMessage } from './messageStore'
import { authenticateForChat, deviceCanAuthenticate } from '../../core/chatLock'
import { statusApi } from '../../modules/status'
import { fromFeed, fromMine, useStatusMedia, type StoryItem } from '../status/model'
import { VerifiedMark, BADGE_SIZE } from '../verified/VerifiedBadge'
import {
  replyPreview, hasThumb, fileTint, shortDuration, isTimerSystem, timerEvent, timerLineKey, timerText, fillLine,
  statusAuthorParam, statusQuoteDetail, messageInfoBuckets, type ReceiptMap
} from './r1123Model'

type Icon = keyof typeof Ionicons.glyphMap

// ---------------------------------------------------------------- disappearing timer line (rows 64–67)

/**
 * "You turned on disappearing messages. New messages will disappear… Tap to change." on the phone that changed it,
 * "<saved name> turned on disappearing messages." on the other. Tapping opens the timer screen (row 65).
 */
export function TimerSystemLine({ msg, nameOf, bg, color, onPress }: { msg: ChatMessage; nameOf: (userId: string) => string; bg?: string; color?: string; onPress?: () => void }) {
  const t = useTheme()
  const r = useRChat23T()
  const c30 = useC30T()
  const r5 = useR5T()
  const locale = useLocale()
  // (MessageBody.system is typed for chat-privacy lines only; timer lines are told apart at runtime.)
  const s: unknown = msg.body.system
  if (!isTimerSystem(s)) return null
  const ev = timerEvent(s.prev, s.ttl) ?? (s.ttl > 0 ? 'on' : 'off')
  const time = timerText(s.ttl, r)
  // TC-258: who changed it, and on which date and at what time (the server's time when it has one).
  const when = lineDateTime(msg.sentAt, locale)
  const head = when
    ? c30(dmLineKey(s.prev, s.ttl, msg.fromMe), { name: nameOf(s.by), ttl: time, date: when.date, time: when.time })
    : fillLine(r(timerLineKey(ev, msg.fromMe)), { name: nameOf(s.by), time })
  const detail = s.ttl > 0 ? ` ${c30('c30.dm.onDetail', { ttl: time })}` : ''
  const fg = color ?? t.colors.textMuted
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => [{ alignSelf: 'center', maxWidth: '90%', flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginVertical: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 12, backgroundColor: bg ?? t.colors.surfaceAlt }, pressed && { opacity: 0.7 }]}>
      <Ionicons name={s.ttl > 0 ? 'timer' : 'timer-outline'} size={14} color={fg} style={{ marginTop: 1 }} />
      <View style={{ flexShrink: 1, alignItems: 'center' }}>
        <Txt size="xs" weight="600" color={fg} style={{ textAlign: 'center' }}>{head}{detail}</Txt>
        {/* 6 Dec (owner mockup): a "Change timer" link under the line. */}
        {!!onPress && <Txt size="xs" weight="800" color={t.colors.primary} style={{ marginTop: 3 }}>{r5('r5.dm.change')}</Txt>}
      </View>
    </Pressable>
  )
}

// ---------------------------------------------------------------- reply bar (rows 54–59)

/** A photo/GIF/sticker thumbnail or a video's first frame, with a play badge on videos. */
export function MediaThumb({ msg, size, video }: { msg: ChatMessage; size: number; video: boolean }) {
  const t = useTheme()
  const b = msg.body
  const { uri } = useTransferMedia(b.transferId, b.mimeType, msg.localUri, b.fileName, msg.conversationKey)
  return (
    <View style={{ width: size, height: size, borderRadius: 8, overflow: 'hidden', backgroundColor: video ? '#111' : t.colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
      {uri && !video ? <Image source={{ uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" /> : null}
      {uri && video ? <VideoFrame uri={uri} /> : null}
      {!uri ? <Ionicons name={video ? 'videocam' : 'image'} size={size * 0.42} color={video ? '#fff' : t.colors.textFaint} /> : null}
      {video && (
        <View pointerEvents="none" style={{ position: 'absolute', width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="play" size={12} color="#fff" style={{ marginLeft: 1 }} />
        </View>
      )}
    </View>
  )
}

/** First frame of a video (paused, muted, no controls). */
function VideoFrame({ uri }: { uri: string }) {
  const player = useVideoPlayer({ uri }, (p) => { p.muted = true; p.loop = false })
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
      <VideoView player={player} style={{ flex: 1 }} contentFit="cover" nativeControls={false} />
    </View>
  )
}

/** A coloured file tile with its extension ("PDF", "DOCX", "ZIP"). */
function FileTile({ icon, ext, tint, size }: { icon: Icon; ext?: string; tint: string; size: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: 8, backgroundColor: tint, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={icon} size={size * 0.42} color="#fff" />
      {!!ext && <Txt size="xs" weight="800" color="#fff" style={{ fontSize: 9, lineHeight: 11 }} numberOfLines={1}>{ext.slice(0, 5)}</Txt>}
    </View>
  )
}

/**
 * The bar above the message box while replying (WhatsApp): who you reply to, then "📷 Photo" with a thumbnail,
 * "🎥 Video" with a frame, play icon and duration, or the original file name with a PDF / document / ZIP icon.
 * The X removes it and the normal composer comes back (row 58).
 */
export function ReplyComposerBar({ msg, who, fallback, onClose }: { msg: ChatMessage; who: string; fallback: string; onClose: () => void }) {
  const t = useTheme()
  const r = useRChat23T()
  const p = useMemo(() => replyPreview(msg.body, r, fallback), [msg.body, r, fallback])
  const thumb = hasThumb(p.kind) && !!(msg.body.transferId || msg.localUri) && !msg.body.viewOnce
  const isVideo = p.kind === 'video' || p.kind === 'videonote'
  return (
    <Row style={{ paddingHorizontal: t.spacing.md, paddingVertical: 8, gap: 10, borderTopWidth: 1, borderTopColor: t.colors.border, backgroundColor: t.colors.surface }}>
      <View style={{ width: 3, alignSelf: 'stretch', borderRadius: 2, backgroundColor: t.colors.primary }} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt size="xs" weight="700" color={t.colors.primary} numberOfLines={1}>{r('rc23.reply.replyingTo').replace('{name}', who)}</Txt>
        <Row gap={5} style={{ marginTop: 2 }}>
          {p.kind !== 'text' && <Ionicons name={p.icon as Icon} size={14} color={t.colors.textMuted} />}
          <Txt size="sm" muted numberOfLines={1} style={{ flexShrink: 1 }}>{p.label}</Txt>
          {p.durationMs ? <Txt size="sm" muted>{`· ${shortDuration(p.durationMs)}`}</Txt> : null}
        </Row>
        {!!p.caption && <Txt size="xs" faint numberOfLines={1}>{p.caption}</Txt>}
      </View>
      {thumb ? <MediaThumb msg={msg} size={44} video={isVideo} />
        : p.isFile ? <FileTile icon={p.icon as Icon} ext={p.ext} tint={fileTint(p.kind)} size={44} /> : null}
      <IconButton name="close" size={20} label={r('rc23.reply.cancel')} onPress={onClose} />
    </Row>
  )
}

// ---------------------------------------------------------------- status reply quote (rows 62, 63)

/** The status a reply points at, from the same cached lists the status viewer uses (null = expired / not loaded). */
function useQuotedStatus(statusId: string, own: boolean, myId: string | null): { item: StoryItem | null; loading: boolean } {
  const mine = useQuery({ queryKey: ['status', 'mine'], queryFn: statusApi.mine, enabled: own, staleTime: 60_000 })
  const feed = useQuery({ queryKey: ['status', 'feed'], queryFn: () => statusApi.feed(100), enabled: !own, staleTime: 60_000 })
  const item = useMemo(() => {
    const list = own ? (mine.data ? fromMine(mine.data, myId ?? 'me') : []) : (feed.data ? fromFeed(feed.data) : [])
    return list.find((s) => s.id === statusId) ?? null
  }, [own, mine.data, feed.data, statusId, myId])
  return { item, loading: own ? mine.isLoading : feed.isLoading }
}

function StatusThumb({ item, size }: { item: StoryItem | null; size: number }) {
  const body = item?.body ?? null
  const kind = body?.kind ?? 'text'
  const media = useStatusMedia(kind === 'image' ? body : null)
  const box = { width: size, height: size * 1.25, borderRadius: 6, overflow: 'hidden' as const, alignItems: 'center' as const, justifyContent: 'center' as const }
  if (!item || !body) return <View style={[box, { backgroundColor: '#475569' }]}><Ionicons name="aperture" size={size * 0.45} color="#fff" /></View>
  if (kind === 'image' && media.uri) return <View style={box}><Image source={{ uri: media.uri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" /></View>
  if (kind === 'text') return <View style={[box, { backgroundColor: body.bg ?? '#7C3AED', padding: 2 }]}><Txt size="xs" weight="700" color="#fff" numberOfLines={3} style={{ fontSize: 7, lineHeight: 9, textAlign: 'center' }}>{body.text ?? ''}</Txt></View>
  const icon: Icon = kind === 'video' ? 'videocam' : kind === 'voice' ? 'mic' : 'image'
  return <View style={[box, { backgroundColor: '#111' }]}><Ionicons name={icon} size={size * 0.45} color="#fff" /></View>
}

/**
 * The quote on a reply to a status: a small preview of the status with "<name> • Status" (row 62); tapping it opens
 * that status in the viewer (row 63). The status belongs to the peer when I replied, to me when they replied.
 */
export function StatusReplyQuote({ statusId, replyFromMe, peerId, myId, authorName, quoteText, mine, onLongPress }:
  { statusId: string; replyFromMe: boolean; peerId: string; myId: string | null; authorName: string; quoteText?: string; mine: boolean; onLongPress?: () => void }) {
  const t = useTheme()
  const r = useRChat23T()
  const router = useRouter()
  const own = !replyFromMe
  const { item, loading } = useQuotedStatus(statusId, own, myId)
  const label = r('rc23.status.of').replace('{name}', own ? r('rc23.status.you') : authorName)
  const detail = statusQuoteDetail(quoteText)
  function open() {
    if (!item && !loading) {
      const msg = r('rc23.status.gone')
      if (Platform.OS === 'android') ToastAndroid.show(msg, ToastAndroid.SHORT); else Alert.alert(msg)
      return
    }
    router.push({ pathname: '/status/view', params: { author: statusAuthorParam(replyFromMe, peerId), statusId } } as never)
  }
  return (
    <Pressable onPress={open} onLongPress={onLongPress} delayLongPress={250} accessibilityRole="button" accessibilityLabel={`${r('rc23.status.open')}: ${label}`}
      style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 8, borderLeftWidth: 3, borderLeftColor: mine ? 'rgba(255,255,255,0.7)' : t.colors.primary, paddingLeft: 8, paddingRight: 6, paddingVertical: 4, marginBottom: 4, backgroundColor: mine ? 'rgba(255,255,255,0.12)' : t.colors.accentSoft, borderRadius: 6 }, pressed && { opacity: 0.7 }]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt size="xs" weight="700" color={mine ? 'rgba(255,255,255,0.95)' : t.colors.primary} numberOfLines={1}>{label}</Txt>
        {!!detail && <Txt size="xs" numberOfLines={1} color={mine ? 'rgba(255,255,255,0.85)' : t.colors.textMuted}>{detail}</Txt>}
      </View>
      <StatusThumb item={item} size={34} />
    </Pressable>
  )
}

// ---------------------------------------------------------------- chat lock toggle (row 51, groups; reusable for contacts)

/**
 * Lock / unlock a chat with the phone's fingerprint, face or PIN (the same lock as the chat's own menu used).
 * Locking asks for the phone's screen lock first; a phone without one is told to set it up.
 */
export function useChatLockToggle(chatKey: string, name: string): { locked: boolean; toggle: () => Promise<void> } {
  const r = useRChat23T()
  const locked = useChatPrefs((s) => s.locked.includes(chatKey))
  async function toggle() {
    const prefs = useChatPrefs.getState()
    if (prefs.locked.includes(chatKey)) { if (await authenticateForChat(name)) useChatPrefs.getState().toggleLock(chatKey); return }
    if (!(await deviceCanAuthenticate())) { Alert.alert(r('rc23.lock.title'), r('rc23.lock.needScreenLock')); return }
    if (await authenticateForChat(name, true) && !useChatPrefs.getState().locked.includes(chatKey)) useChatPrefs.getState().toggleLock(chatKey)
  }
  return { locked, toggle }
}

/** A settings-style row: icon, title, sub-line and a switch-like state chip. */
export function InfoRow({ icon, title, sub, onPress, trailing }: { icon: Icon; title: string; sub?: string; onPress: () => void; trailing?: React.ReactNode }) {
  const t = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [{ paddingHorizontal: t.spacing.lg, paddingVertical: 12 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Row gap={14}>
        <Ionicons name={icon} size={22} color={t.colors.text} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt weight="600">{title}</Txt>
          {!!sub && <Txt size="xs" muted numberOfLines={2}>{sub}</Txt>}
        </View>
        {trailing}
      </Row>
    </Pressable>
  )
}

/** On/off pill used as a switch look-alike (the whole row is the touch target). */
export function OnOffPill({ on }: { on: boolean }) {
  const t = useTheme()
  return (
    <View style={{ width: 44, height: 26, borderRadius: 13, padding: 3, backgroundColor: on ? t.colors.primary : t.colors.surfaceAlt, borderWidth: on ? 0 : 1, borderColor: t.colors.border, alignItems: on ? 'flex-end' : 'flex-start', justifyContent: 'center' }}>
      <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff' }} />
    </View>
  )
}

// ---------------------------------------------------------------- group Message info (rows 81, 126)

/**
 * Read by → Delivered to → Not delivered, live from the message's receipts (a member moves up as their receipts
 * arrive). What the group's settings hide is explained instead of showing a misleading empty list.
 */
export function MessageInfoLists({ msg, members, myId, nameOf, showReaders, showTimes, showDelivery }:
  { msg: ChatMessage; members: { userId: string; joinedAt?: string }[] | undefined; myId: string | null; nameOf: (id: string) => string; showReaders: boolean; showTimes: boolean; showDelivery: boolean }) {
  const t = useTheme()
  const r = useRChat23T()
  const b = messageInfoBuckets(msg.receipts as ReceiptMap | undefined, members, myId, msg.sentAt)
  const note = (k: RChat23Key) => <Txt size="sm" muted style={{ paddingVertical: 8 }}>{r(k)}</Txt>
  return (
    <>
      <InfoHead icon="checkmark-done" color={t.colors.primary} label={r('rc23.info.readBy')} />
      {!showReaders ? note('rc23.info.readsOff')
        : b.readBy.length === 0 ? note('rc23.info.nobody')
        : b.readBy.map((x) => <InfoPerson key={x.userId} userId={x.userId} name={nameOf(x.userId)} at={showTimes ? x.at : undefined} />)}
      <InfoSep />
      <InfoHead icon="checkmark-done" color={t.colors.textFaint} label={r('rc23.info.deliveredTo')} />
      {!showDelivery ? note('rc23.info.deliveryOff')
        : b.deliveredTo.length === 0 ? note(showReaders && b.readBy.length > 0 && b.notDelivered.length === 0 ? 'rc23.info.everyoneRead' : 'rc23.info.nobody')
        : b.deliveredTo.map((x) => <InfoPerson key={x.userId} userId={x.userId} name={nameOf(x.userId)} at={x.at} />)}
      {showDelivery && b.notDelivered.length > 0 && <>
        <InfoSep />
        <InfoHead icon="checkmark" color={t.colors.textFaint} label={r('rc23.info.notDelivered')} />
        {b.notDelivered.map((uid) => <InfoPerson key={uid} userId={uid} name={nameOf(uid)} hint={r('rc23.info.waiting')} />)}
      </>}
    </>
  )
}

function infoTime(at?: string): string | null {
  return at ? new Date(at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : null
}

function InfoPerson({ userId, name, at, hint }: { userId: string; name: string; at?: string; hint?: string }) {
  const t = useTheme()
  const when = infoTime(at)
  return (
    <Row gap={12} style={{ paddingVertical: 8 }}>
      <Ionicons name="person-circle" size={32} color={t.colors.textFaint} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Row gap={4}><Txt weight="600" numberOfLines={1} style={{ flexShrink: 1 }}>{name}</Txt><VerifiedMark userId={userId} size={BADGE_SIZE.list} /></Row>
        {!!hint && <Txt size="xs" faint numberOfLines={1}>{hint}</Txt>}
      </View>
      {!!when && <Txt size="xs" muted>{when}</Txt>}
    </Row>
  )
}

function InfoHead({ icon, color, label }: { icon: Icon; color: string; label: string }) {
  return <Row gap={8} style={{ marginTop: 6 }}><Ionicons name={icon} size={18} color={color} /><Txt weight="700">{label}</Txt></Row>
}

function InfoSep() {
  const t = useTheme()
  return <View style={{ height: 0.5, backgroundColor: t.colors.border, marginVertical: 10 }} />
}
