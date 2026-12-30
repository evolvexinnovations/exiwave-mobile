import { useEffect, useMemo, useRef, useState } from 'react'
import { View, Pressable, Modal, ScrollView, Text } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Txt, Row } from '../../ui/components'
import { PeerAvatar } from '../../ui/PhotoAvatar'
import { useTheme } from '../../ui/theme'
import { clockTime } from '../../shared/time'
import { callsApi } from '../../modules/calls'
import { useCallStore } from '../../core/calls/callStore'
import { useAuthStore } from '../../core/auth/authStore'
import { useRChatT } from '../../core/i18n/extra/r1116Chat'
import { useUiT } from '../../core/i18n/extra/ui'
import { useR5T } from '../../core/i18n/extra/r1205'
import { groupCallCards } from '../calls/groupCallHistory'
import type { ChatMessage } from './messageStore'
import { useDisplayName } from './names'
import { useT } from '../../core/i18n'
import { reactionRows, reactionTabs, reactorName, callCardsFor, callDurationLabel, badgeText, CALL_CARD_PREFIX, type CallCard } from './r1116Model'
import { useT1229 } from '../../core/i18n/extra/tester1229'
import { useClearedCalls, afterClear } from './clearedCalls'

// ---------------------------------------------------------------- who reacted (row 68)

/**
 * WhatsApp's reactions sheet: tap a reaction under a message → everyone who reacted and with what, "You"
 * first; tapping your own row takes your reaction off. Tabs filter by emoji.
 */
export function ReactionsSheet({ msg, nameOf, onClose, onRemove }: { msg: ChatMessage | null; nameOf: (userId: string) => string; onClose: () => void; onRemove: (emoji: string) => void }) {
  const t = useTheme()
  const r = useRChatT()
  const myId = useAuthStore((s) => s.userId)
  const [tab, setTab] = useState<string | null>(null)
  const [shownFor, setShownFor] = useState<string | null>(null)
  if ((msg?.id ?? null) !== shownFor) { setShownFor(msg?.id ?? null); setTab(null) }
  const rows = useMemo(() => reactionRows(msg?.reactions, myId), [msg?.reactions, myId])
  const tabs = useMemo(() => reactionTabs(msg?.reactions), [msg?.reactions])
  const shown = tab ? rows.filter((x) => x.emoji === tab) : rows
  const pill = (active: boolean) => ({ flexDirection: 'row' as const, alignItems: 'center' as const, gap: 4, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: active ? t.colors.accentSoft : 'transparent', borderWidth: 1, borderColor: active ? t.colors.primary : t.colors.border })
  return (
    <Modal visible={!!msg && rows.length > 0} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ maxHeight: '70%', backgroundColor: t.colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, borderColor: t.colors.border, paddingBottom: 28, paddingTop: 8 }}>
          <View style={{ alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: t.colors.textFaint, opacity: 0.5, marginBottom: 10 }} />
          <Txt size="lg" weight="800" style={{ paddingHorizontal: t.spacing.lg, marginBottom: 8 }} accessibilityRole="header">{r('rchat.react.title')}</Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: t.spacing.lg, gap: 8, paddingBottom: 8 }}>
            <Pressable onPress={() => setTab(null)} accessibilityRole="tab" accessibilityState={{ selected: tab === null }} style={pill(tab === null)}>
              <Txt size="sm" weight="700">{r('rchat.react.all').replace('{n}', String(rows.length))}</Txt>
            </Pressable>
            {tabs.map((x) => (
              <Pressable key={x.emoji} onPress={() => setTab(x.emoji)} accessibilityRole="tab" accessibilityState={{ selected: tab === x.emoji }} style={pill(tab === x.emoji)}>
                <Glyph size={16}>{x.emoji}</Glyph>
                <Txt size="sm" weight="700">{x.count}</Txt>
              </Pressable>
            ))}
          </ScrollView>
          <View style={{ height: 0.5, backgroundColor: t.colors.border }} />
          <ScrollView>
            {shown.map((x) => <ReactorRow key={x.userId} row={x} fallbackName={nameOf} onRemove={() => { onRemove(x.emoji); onClose() }} />)}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

/**
 * One person in the reactions sheet. 6 Dec (owner): the sheet showed "ExiWave user" for people whose profile the chat
 * hadn't loaded yet (group members who never wrote, people not in your contacts). Each row now looks the name up
 * itself, the same way message senders are named: your saved name → phone's address book → number → "~ their name".
 */
function ReactorRow({ row, fallbackName, onRemove }: { row: { userId: string; emoji: string; mine: boolean }; fallbackName: (userId: string) => string; onRemove: () => void }) {
  const t = useTheme()
  const r = useRChatT()
  const tr = useT()
  const looked = useDisplayName(row.mine ? null : row.userId)
  const name = row.mine ? r('rchat.react.you') : reactorName(looked, fallbackName(row.userId), ['…', '', 'ExiWave user', tr('common.exiUser'), tr('common.unknown')])
  return (
    <Pressable disabled={!row.mine} onPress={onRemove} accessibilityRole={row.mine ? 'button' : undefined}
      accessibilityLabel={row.mine ? `${name} ${row.emoji}. ${r('rchat.react.tapRemove')}` : `${name} ${row.emoji}`}
      style={({ pressed }) => [{ paddingHorizontal: t.spacing.lg, paddingVertical: 10 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Row gap={12}>
        <PeerAvatar name={name} id={row.userId} size={40} />
        <View style={{ flex: 1 }}>
          <Txt weight="700" numberOfLines={1}>{name}</Txt>
          {row.mine && <Txt size="xs" muted>{r('rchat.react.tapRemove')}</Txt>}
        </View>
        <Glyph size={24}>{row.emoji}</Glyph>
      </Row>
    </Pressable>
  )
}

function Glyph({ children, size }: { children: string; size: number }) {
  return <Text allowFontScaling={false} style={{ fontSize: size, lineHeight: Math.round(size * 1.25), includeFontPadding: false, color: '#000' }}>{children}</Text>
}

// ---------------------------------------------------------------- call cards (row 76)

/**
 * Ended 1:1 calls with this person as chat rows (merge with groupModel.mergeByTime). Reads the same call
 * history as the Calls tab and refreshes it when a call on this phone finishes, so the card appears right
 * after hanging up. Group chats: none (the server keeps no per-group call history).
 */
export function useCallCardMessages(conversationKey: string, peerId: string | null): { rows: ChatMessage[]; byId: Map<string, CallCard> } {
  const myId = useAuthStore((s) => s.userId)
  const qc = useQueryClient()
  const phase = useCallStore((s) => s.phase)
  const q = useQuery({ queryKey: ['calls'], queryFn: async () => (await callsApi.history(0, 100)).items, enabled: !!peerId, staleTime: 30_000, retry: false })
  const prevPhase = useRef(phase)
  useEffect(() => {
    const was = prevPhase.current
    prevPhase.current = phase
    if (!peerId || was === phase || (phase !== 'idle' && phase !== 'ended')) return
    // The server closes the call a moment after hang-up: look twice.
    const a = setTimeout(() => { void qc.invalidateQueries({ queryKey: ['calls'] }) }, 1200)
    const b = setTimeout(() => { void qc.invalidateQueries({ queryKey: ['calls'] }) }, 5000)
    return () => { clearTimeout(a); clearTimeout(b) }
  }, [phase, peerId, qc])
  const clearedAt = useClearedCalls((st) => st.clearedAt[conversationKey.toLowerCase()])
  return useMemo(() => {
    const cards = peerId ? afterClear(callCardsFor(q.data, peerId, myId), clearedAt) : []
    const byId = new Map<string, CallCard>()
    const rows = cards.map((c): ChatMessage => {
      byId.set(CALL_CARD_PREFIX + c.id, c)
      return { id: CALL_CARD_PREFIX + c.id, envelopeId: null, conversationKey, fromMe: c.direction === 'outgoing' || c.direction === 'noAnswer', senderId: '', body: { kind: 'system', sentAt: c.at }, sentAt: c.at, state: 'read' }
    })
    return { rows, byId }
  }, [q.data, peerId, myId, conversationKey, clearedAt])
}

/** 5 Dec: the same cards for a GROUP's calls (started by me / joined / missed), from GET /groups/{id}/calls. */
export function useGroupCallCardMessages(conversationKey: string, groupId: string | null): { rows: ChatMessage[]; byId: Map<string, CallCard> } {
  const myId = useAuthStore((s) => s.userId)
  const qc = useQueryClient()
  const phase = useCallStore((s) => s.phase)
  const q = useQuery({ queryKey: ['group', groupId, 'calls'], queryFn: () => callsApi.groupCallsIn(groupId!), enabled: !!groupId, staleTime: 30_000, retry: false })
  const prevPhase = useRef(phase)
  useEffect(() => {
    const was = prevPhase.current
    prevPhase.current = phase
    if (!groupId || was === phase || (phase !== 'idle' && phase !== 'ended')) return
    const a = setTimeout(() => { void qc.invalidateQueries({ queryKey: ['group', groupId, 'calls'] }) }, 1500)
    const b = setTimeout(() => { void qc.invalidateQueries({ queryKey: ['group', groupId, 'calls'] }) }, 6000)
    return () => { clearTimeout(a); clearTimeout(b) }
  }, [phase, groupId, qc])
  const clearedAt = useClearedCalls((st) => st.clearedAt[conversationKey.toLowerCase()])
  return useMemo(() => {
    const byId = new Map<string, CallCard>()
    const rows = (groupId ? afterClear(groupCallCards(q.data, myId), clearedAt) : []).map((c): ChatMessage => {
      byId.set(CALL_CARD_PREFIX + c.id, c)
      return { id: CALL_CARD_PREFIX + c.id, envelopeId: null, conversationKey, fromMe: c.direction === 'outgoing', senderId: '', body: { kind: 'system', sentAt: c.at }, sentAt: c.at, state: 'read' }
    })
    return { rows, byId }
  }, [q.data, groupId, myId, conversationKey, clearedAt])
}

/** WhatsApp-style call card: "Voice call · Outgoing · 3:24", "Missed video call", tap to call back. */
export function CallCardRow({ card, onPress, onWallpaper, onRecord }: { card: CallCard; onPress: () => void; onWallpaper?: boolean; onRecord?: (mode: 'voice' | 'videonote') => void }) {
  const t = useTheme()
  const r = useRChatT()
  const t9 = useT1229()
  const mine = card.direction === 'outgoing' || card.direction === 'noAnswer'
  const missed = card.direction === 'missed'
  const video = card.media === 'VIDEO'
  const r5 = useR5T()
  const title = card.group
    ? r5(missed ? (video ? 'r5.gcall.missedVideo' : 'r5.gcall.missedVoice') : (video ? 'r5.gcall.video' : 'r5.gcall.voice'))
    : missed ? r(video ? 'rchat.call.missedVideo' : 'rchat.call.missedVoice') : r(video ? 'rchat.call.video' : 'rchat.call.voice')
  const dur = card.durationMs > 0 ? ` · ${callDurationLabel(card.durationMs)}` : ''
  const sub = card.direction === 'missed' ? (card.group ? r5('r5.gcall.callAgain') : '') : card.direction === 'noAnswer' ? r('rchat.call.noAnswer')
    : card.group ? `${r5(card.direction === 'outgoing' ? 'r5.gcall.started' : 'r5.gcall.joined')}${dur}`
    : `${r(card.direction === 'incoming' ? 'rchat.call.incoming' : 'rchat.call.outgoing')}${dur}`
  const arrow: keyof typeof Ionicons.glyphMap = mine ? 'arrow-up-outline' : 'arrow-down-outline'
  const tone = missed ? t.colors.danger : t.colors.primary
  // 29 Dec (tester row 54): my call that wasn't answered — one card with "Record voice message" (or video) and Call again.
  const unanswered = card.direction === 'noAnswer' && !card.group && !!onRecord
  const top = (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${title}. ${sub}. ${clockTime(card.at)}. ${r('rchat.call.callBack')}`}
      style={({ pressed }) => [unanswered ? { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 9 } : { alignSelf: mine ? 'flex-end' : 'flex-start', minWidth: 210, maxWidth: '82%', flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 16, backgroundColor: t.colors.bubbleTheirs, borderWidth: onWallpaper ? 0 : 1, borderColor: t.colors.border, marginVertical: 2 }, pressed && { opacity: 0.7 }]}>
      <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: missed ? 'rgba(239,68,68,0.14)' : t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={video ? 'videocam' : 'call'} size={18} color={tone} />
        {/* Owner's picture: a small red ✕ on the icon of a call nobody answered. */}
        {unanswered && <Ionicons name="close" size={13} color="#EF4444" style={{ position: 'absolute', top: 2, right: 1 }} />}
      </View>
      <View style={{ flex: 1 }}>
        <Txt weight="700" color={missed ? t.colors.danger : t.colors.bubbleInText} numberOfLines={1}>{title}</Txt>
        <Row gap={4}>
          <Ionicons name={arrow} size={12} color={missed ? t.colors.danger : t.colors.textMuted} style={{ transform: [{ rotate: '45deg' }] }} />
          {!!sub && <Txt size="xs" muted numberOfLines={1} style={{ flexShrink: 1 }}>{sub}</Txt>}
        </Row>
      </View>
      <Txt size="xs" faint style={{ fontSize: 10, alignSelf: 'flex-end' }}>{clockTime(card.at)}</Txt>
    </Pressable>
  )
  if (!unanswered) return top
  // Owner's picture: the two actions side by side under the call, split by a thin line.
  const action = (icon: keyof typeof Ionicons.glyphMap, label: string, onTap: () => void) => (
    <Pressable onPress={onTap} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 8, paddingVertical: 11 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
      <Ionicons name={icon} size={17} color={t.colors.primary} />
      <Txt size="sm" weight="700" color={t.colors.primary} numberOfLines={1} style={{ flexShrink: 1 }}>{label}</Txt>
    </Pressable>
  )
  return (
    <View collapsable={false} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', minWidth: 270, maxWidth: '88%', borderRadius: 16, backgroundColor: t.colors.bubbleTheirs, borderWidth: onWallpaper ? 0 : 1, borderColor: t.colors.border, marginVertical: 2, overflow: 'hidden' }}>
      {top}
      <View style={{ height: 1, backgroundColor: t.colors.border }} />
      <View style={{ flexDirection: 'row', alignItems: 'stretch' }}>
        {action(video ? 'videocam-outline' : 'mic-outline', t9(video ? 'mc.recVideo' : 'mc.recVoice'), () => onRecord!(video ? 'videonote' : 'voice'))}
        <View style={{ width: 1, marginVertical: 8, backgroundColor: t.colors.border }} />
        {action(video ? 'videocam-outline' : 'call-outline', t9('mc.callAgain'), onPress)}
      </View>
    </View>
  )
}

// ---------------------------------------------------------------- jump to latest (row 49)

/** The floating ↓ button over the chat when scrolled up, with the count of new messages since. */
export function JumpToLatestButton({ visible, count, onPress }: { visible: boolean; count: number; onPress: () => void }) {
  const t = useTheme()
  const r = useRChatT()
  if (!visible) return null
  return (
    <Pressable onPress={onPress} hitSlop={8} accessibilityRole="button" accessibilityLabel={count > 0 ? r('rchat.jumpNew').replace('{n}', String(count)) : r('rchat.jump')}
      style={({ pressed }) => [{ position: 'absolute', right: 14, bottom: 12, width: 46, height: 46, borderRadius: 23, backgroundColor: t.colors.primary, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 5 }, pressed && { opacity: 0.75 }]}>
      {/* 5 Dec (owner icon options, #3 "Jump to Latest"): an arrow in a ring on the brand colour. */}
      <Ionicons name="arrow-down-circle-outline" size={30} color="#fff" />
      {count > 0 && (
        <View style={{ position: 'absolute', top: -8, right: -4, minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 5, backgroundColor: '#22C55E', alignItems: 'center', justifyContent: 'center' }}>
          <Txt size="xs" weight="800" color="#fff" style={{ fontSize: 11, lineHeight: 14 }}>{badgeText(count)}</Txt>
        </View>
      )}
    </Pressable>
  )
}

// ---------------------------------------------------------------- admin-only groups (row 105)

/** Replaces the message box for plain members when only admins may send (like WhatsApp). */
export function AdminsOnlyNotice() {
  const t = useTheme()
  const r = useRChatT()
  return (
    <View accessibilityRole="text" style={{ paddingHorizontal: t.spacing.lg, paddingVertical: 14, borderTopWidth: 1, borderTopColor: t.colors.border, backgroundColor: t.colors.glass, alignItems: 'center', gap: 2 }}>
      <Row gap={6}>
        <Ionicons name="lock-closed-outline" size={15} color={t.colors.textMuted} />
        <Txt weight="700" muted style={{ textAlign: 'center' }}>{r('rchat.admins.title')}</Txt>
      </Row>
      <Txt size="xs" faint style={{ textAlign: 'center' }}>{r('rchat.admins.sub')}</Txt>
    </View>
  )
}

// ---------------------------------------------------------------- blocked contact (10 Dec)

/**
 * Replaces the message box for a contact you've blocked: "only 2 options should be displayed delete chat
 * or unblock no option to send message should be displayed" - so there is no text field, attach, mic or
 * send here at all, just these two actions.
 */
export function BlockedContactNotice({ onDeleteChat, onUnblock }: { onDeleteChat: () => void; onUnblock: () => void }) {
  const t = useTheme()
  const r = useRChatT()
  const tr = useT()
  const u = useUiT()
  return (
    <View accessibilityRole="text" style={{ paddingHorizontal: t.spacing.lg, paddingVertical: 14, borderTopWidth: 1, borderTopColor: t.colors.border, backgroundColor: t.colors.glass, alignItems: 'center', gap: 10 }}>
      <Row gap={6}>
        <Ionicons name="person-remove-outline" size={15} color={t.colors.textMuted} />
        <Txt weight="700" muted style={{ textAlign: 'center' }}>{r('rchat.blocked.title')}</Txt>
      </Row>
      <Row gap={10}>
        <Pressable onPress={onDeleteChat} accessibilityRole="button" accessibilityLabel={u('ui.deleteChat')}
          style={({ pressed }) => [{ paddingHorizontal: 16, paddingVertical: 9, borderRadius: 20, borderWidth: 1, borderColor: t.colors.border }, pressed && { opacity: 0.7 }]}>
          <Txt weight="700">{u('ui.deleteChat')}</Txt>
        </Pressable>
        <Pressable onPress={onUnblock} accessibilityRole="button" accessibilityLabel={tr('chat.menu.unblock')}
          style={({ pressed }) => [{ paddingHorizontal: 16, paddingVertical: 9, borderRadius: 20, backgroundColor: t.colors.primary }, pressed && { opacity: 0.8 }]}>
          <Txt weight="700" color="#fff">{tr('chat.menu.unblock')}</Txt>
        </Pressable>
      </Row>
    </View>
  )
}
