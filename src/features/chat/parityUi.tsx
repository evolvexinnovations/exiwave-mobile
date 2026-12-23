import { safeThumb } from './linkPreview'
import { useMemo, useState } from 'react'
import { PeerAvatar } from '../../ui/PhotoAvatar'
import { openLinkChecked } from '../security/SipNotes'
import { FlatList, Image, Linking, Pressable, Text, TextInput, View } from 'react-native'
import { Modal } from '../../ui/SheetModal'
import { Ionicons } from '@expo/vector-icons'
import { useQuery } from '@tanstack/react-query'
import { Txt, Row, Avatar, Screen, IconButton, lineFactor } from '../../ui/components'
import { useTheme } from '../../ui/theme'
import { useT } from '../../core/i18n'
import { useParT } from '../../core/i18n/extra/parity'
import { useContacts } from '../../hooks/useMe'
import { useAuthStore } from '../../core/auth/authStore'
import { forwardTargets } from './forwardModel'
import { useR8T } from '../../core/i18n/extra/round8chat'
import { groupsApi } from '../../modules/groups'
import { EmojiPanel } from './EmojiPanel'
import { parseFormatted } from './formatting'
import { useMediaPrefs, FONT_SCALE, MAX_PHONE_FONT_SCALE } from './mediaPrefs'
import type { MessageBody } from '../../core/crypto/envelope'
import type { ChatMessage } from './messageStore'
import { allMatches } from './r1123Model'
import { useRChat23T } from '../../core/i18n/extra/r1123Chat'

/** Message text with WhatsApp formatting, tappable links and highlighted @mentions. */
export function FormattedText({ text, color, linkColor, mentionNames, highlight, onLongPress }: { text: string; color: string; linkColor: string; mentionNames?: string[]; highlight?: string; onLongPress?: () => void }) {
  const t = useTheme()
  const segs = useMemo(() => parseFormatted(text, mentionNames), [text, mentionNames])
  const fs = Math.round(t.font.md * FONT_SCALE[useMediaPrefs((st) => st.fontSize)])
  const needle = highlight?.trim().toLocaleLowerCase()
  return (
    <Text maxFontSizeMultiplier={MAX_PHONE_FONT_SCALE} style={{ color, fontSize: fs, lineHeight: Math.round(fs * lineFactor()) }} onLongPress={onLongPress}>
      {segs.map((s, i) => {
        const style = {
          fontWeight: s.bold || s.mention ? ('700' as const) : undefined,
          fontStyle: s.italic ? ('italic' as const) : undefined,
          textDecorationLine: s.strike ? ('line-through' as const) : s.url ? ('underline' as const) : undefined,
          fontFamily: s.mono ? 'monospace' : undefined,
          color: s.url || s.mention ? linkColor : undefined
        }
        const content = needle && !s.url ? highlightParts(s.text, needle, '#FDE68A') : s.text
        if (s.url) return <Text key={i} style={style} onPress={() => { void openLinkChecked(s.url!) }} onLongPress={onLongPress} accessibilityRole="link">{content}</Text>
        return <Text key={i} style={style}>{content}</Text>
      })}
    </Text>
  )
}

function highlightParts(text: string, needle: string, bg: string): React.ReactNode {
  const low = text.toLocaleLowerCase()
  const parts: React.ReactNode[] = []
  let i = 0, k = low.indexOf(needle)
  if (k === -1) return text
  while (k !== -1) {
    if (k > i) parts.push(text.slice(i, k))
    parts.push(<Text key={k} style={{ backgroundColor: bg, color: '#111' }}>{text.slice(k, k + needle.length)}</Text>)
    i = k + needle.length
    k = low.indexOf(needle, i)
  }
  if (i < text.length) parts.push(text.slice(i))
  return parts
}

/**
 * The preview card under a message with a link. 22 Dec (owner mockup): the page's picture across the top (made
 * by the sender — see linkThumb.ts), then the title, a short description and the site with a link icon.
 */
export function LinkCard({ link, mine, onLongPress }: { link: NonNullable<MessageBody['link']>; mine: boolean; onLongPress?: () => void }) {
  const t = useTheme()
  const fg = mine ? 'rgba(255,255,255,0.97)' : t.colors.text
  const sub = mine ? 'rgba(255,255,255,0.78)' : t.colors.textMuted
  const thumb = safeThumb(link.thumb)
  const site = link.site || hostOf(link.url)
  return (
    <Pressable onPress={() => { void openLinkChecked(link.url) }} onLongPress={onLongPress} delayLongPress={250} accessibilityRole="link" accessibilityLabel={[link.title, site].filter(Boolean).join(', ') || link.url}
      style={({ pressed }) => [{ borderRadius: 12, overflow: 'hidden', marginBottom: 6, backgroundColor: mine ? 'rgba(0,0,0,0.18)' : t.colors.surfaceAlt, borderWidth: 1, borderColor: mine ? 'rgba(255,255,255,0.22)' : t.colors.glassBorder }, pressed && { opacity: 0.85 }]}>
      {thumb && <Image source={{ uri: thumb }} style={{ width: '100%', aspectRatio: 1.91 }} resizeMode="cover" accessibilityIgnoresInvertColors />}
      <View style={{ padding: 10, gap: 3, ...(thumb ? {} : { borderLeftWidth: 3, borderLeftColor: mine ? 'rgba(255,255,255,0.7)' : t.colors.primary }) }}>
        {!!link.title && <Txt size="sm" weight="800" color={fg} numberOfLines={2}>{link.title}</Txt>}
        {!!link.description && <Txt size="xs" color={sub} numberOfLines={2}>{link.description}</Txt>}
        {!!site && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 }}>
            <Ionicons name="link-outline" size={13} color={sub} />
            <Txt size="xs" weight="600" color={sub} numberOfLines={1} style={{ flexShrink: 1 }}>{site}</Txt>
          </View>
        )}
      </View>
    </Pressable>
  )
}

function hostOf(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, '') } catch { return '' }
}

/** "Your security code with X changed" — WhatsApp's key-change notice. */
export function SecurityNotice({ name, onVerify, onDismiss }: { name: string; onVerify: () => void; onDismiss: () => void }) {
  const t = useTheme()
  const par = useParT()
  return (
    <Row style={{ alignSelf: 'center', maxWidth: '94%', marginVertical: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: t.colors.surface, borderWidth: 1, borderColor: t.colors.border, gap: 8 }}>
      <Pressable onPress={onVerify} accessibilityRole="button" style={{ flex: 1, flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <Ionicons name="shield-checkmark-outline" size={18} color={'#F59E0B'} />
        <Txt size="xs" style={{ flexShrink: 1 }}>{par('par.securityChanged', { name })}</Txt>
      </Pressable>
      <Pressable onPress={onDismiss} hitSlop={8} accessibilityRole="button" accessibilityLabel={par('par.ok')}>
        <Txt size="xs" weight="800" color={t.colors.primary}>{par('par.ok')}</Txt>
      </Pressable>
    </Row>
  )
}

/** Pinned messages bar under the header: shows one pin; tapping jumps to it and moves to the next. */
export function PinnedBar({ pinned, preview, onJump, onUnpin }: { pinned: ChatMessage[]; preview: (m: ChatMessage) => string; onJump: (m: ChatMessage) => void; onUnpin: (m: ChatMessage) => void }) {
  const t = useTheme()
  const par = useParT()
  const [idx, setIdx] = useState(0)
  if (pinned.length === 0) return null
  const i = idx % pinned.length
  const m = pinned[i]
  return (
    <Row style={{ paddingHorizontal: 12, paddingVertical: 8, gap: 10, backgroundColor: t.colors.surface, borderBottomWidth: 1, borderBottomColor: t.colors.border }}>
      <View style={{ gap: 2 }}>
        {pinned.map((p, k) => <View key={p.id} style={{ width: 3, height: pinned.length > 1 ? 10 : 24, borderRadius: 2, backgroundColor: k === i ? t.colors.primary : t.colors.border }} />)}
      </View>
      <Pressable onPress={() => { onJump(m); setIdx(i + 1) }} accessibilityRole="button" accessibilityLabel={par('par.pinnedMessage')} style={{ flex: 1 }}>
        <Txt size="xs" weight="700" color={t.colors.primary}>{par('par.pinnedMessage')}{pinned.length > 1 ? ` ${i + 1}/${pinned.length}` : ''}</Txt>
        <Txt size="sm" numberOfLines={1} muted>{preview(m)}</Txt>
      </Pressable>
      <Pressable onPress={() => onUnpin(m)} hitSlop={8} accessibilityRole="button" accessibilityLabel={par('par.unpin')}>
        <Ionicons name="pin" size={18} color={t.colors.textMuted} />
      </Pressable>
    </Row>
  )
}

/** Header shown while messages are selected (multi-select). */
/**
 * The bar shown while messages are selected (WhatsApp): ✕, "N selected", then Reply (one message), Star, Copy,
 * Forward, Delete and ⋮ More (one message: react, edit, pin, info … - the full action sheet).
 */
export function SelectionHeader({ count, allStarred, canCopy, onClose, onStar, onCopy, onForward, onDelete, onReply, onMore, moreLabel }: { count: number; allStarred: boolean; canCopy: boolean; onClose: () => void; onStar: () => void; onCopy: () => void; onForward: () => void; onDelete: () => void; onReply?: () => void; onMore?: () => void; moreLabel?: string }) {
  const t = useTheme()
  const par = useParT()
  const tr = useT()
  const btn = (icon: keyof typeof Ionicons.glyphMap, label: string, onPress: () => void) => (
    <Pressable onPress={onPress} hitSlop={6} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [{ width: 40, height: 42, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.6 }]}>
      <Ionicons name={icon} size={22} color={t.colors.text} />
    </Pressable>
  )
  return (
    <Row style={{ paddingLeft: 6, paddingRight: 8, paddingVertical: 6, gap: 2, backgroundColor: t.colors.glass, borderBottomWidth: 1, borderBottomColor: t.colors.border }}>
      {btn('close', tr('common.cancel'), onClose)}
      {/* Just the number, like WhatsApp (the bar is full with one message selected); read out as "N selected". */}
      <View accessible accessibilityLabel={par('par.selected', { n: count })} style={{ flex: 1, marginLeft: 8, minWidth: 0 }}>
        <Txt weight="800" size="xl" numberOfLines={1}>{count}</Txt>
      </View>
      {count === 1 && onReply && btn('arrow-undo-outline', tr('chat.reply'), onReply)}
      {btn(allStarred ? 'star' : 'star-outline', par(allStarred ? 'par.unstar' : 'par.star'), onStar)}
      {canCopy && btn('copy-outline', par('par.copy'), onCopy)}
      {btn('arrow-redo-outline', tr('chat.forward'), onForward)}
      {btn('trash-outline', tr('common.delete'), onDelete)}
      {count === 1 && onMore && btn('ellipsis-vertical', moreLabel ?? tr('common.edit'), onMore)}
    </Row>
  )
}

/** In-chat search header: type, see "2 of 7", step up/down through matches. */
export function ChatSearchHeader({ query, onQuery, index, total, onPrev, onNext, onClose, onDate, dateLabel }: { query: string; onQuery: (q: string) => void; index: number; total: number; onPrev: () => void; onNext: () => void; onClose: () => void; onDate?: () => void; dateLabel?: string }) {
  const t = useTheme()
  const par = useParT()
  const tr = useT()
  return (
    <Row style={{ paddingLeft: 6, paddingRight: 8, paddingVertical: 6, gap: 4, backgroundColor: t.colors.glass, borderBottomWidth: 1, borderBottomColor: t.colors.border }}>
      <Pressable onPress={onClose} hitSlop={6} accessibilityRole="button" accessibilityLabel={tr('common.cancel')} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="chevron-back" size={24} color={t.colors.text} />
      </Pressable>
      <TextInput autoFocus value={query} onChangeText={onQuery} placeholder={par('par.searchPlaceholder')} placeholderTextColor={t.colors.textFaint} returnKeyType="search" onSubmitEditing={onPrev}
        accessibilityLabel={par('par.searchPlaceholder')} style={{ flex: 1, color: t.colors.text, fontSize: t.font.md, paddingVertical: 8 }} />
      {!!query.trim() && <Txt size="xs" muted>{total ? par('par.searchCount', { i: index + 1, n: total }) : par('par.noMatches')}</Txt>}
      {!!onDate && (
        <Pressable onPress={onDate} hitSlop={6} accessibilityRole="button" accessibilityLabel={dateLabel} style={{ width: 36, height: 40, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="calendar-outline" size={21} color={t.colors.text} />
        </Pressable>
      )}
      <Pressable onPress={onPrev} disabled={!total} hitSlop={6} accessibilityRole="button" accessibilityLabel="▲" style={{ width: 36, height: 40, alignItems: 'center', justifyContent: 'center', opacity: total ? 1 : 0.4 }}>
        <Ionicons name="chevron-up" size={22} color={t.colors.text} />
      </Pressable>
      <Pressable onPress={onNext} disabled={!total} hitSlop={6} accessibilityRole="button" accessibilityLabel="▼" style={{ width: 36, height: 40, alignItems: 'center', justifyContent: 'center', opacity: total ? 1 : 0.4 }}>
        <Ionicons name="chevron-down" size={22} color={t.colors.text} />
      </Pressable>
    </Row>
  )
}

/** "+" in the reaction row: react with any emoji. */
export function EmojiReactionPicker({ visible, onPick, onClose }: { visible: boolean; onPick: (e: string) => void; onClose: () => void }) {
  const t = useTheme()
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: t.colors.overlay, justifyContent: 'flex-end' }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: t.colors.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, overflow: 'hidden', paddingBottom: 12 }}>
          <EmojiPanel onEmoji={onPick} onBackspace={() => {}} onStickers={onClose} />
        </Pressable>
      </Pressable>
    </Modal>
  )
}

export type ForwardTarget = { kind: 'direct' | 'group'; id: string; name: string }

/** Forward to several chats at once (up to `limit`; 1 for "forwarded many times" messages). */
export function MultiForwardPicker({ visible, limit, onClose, onSend }: { visible: boolean; limit: number; onClose: () => void; onSend: (targets: ForwardTarget[]) => void }) {
  const t = useTheme()
  const tr = useT()
  const par = useParT()
  const { contacts } = useContacts()
  const groups = useQuery({ queryKey: ['groups'], queryFn: async () => (await groupsApi.mine(0, 100)).items, staleTime: 60_000, enabled: visible })
  const [q, setQ] = useState('')
  const [picked, setPicked] = useState<ForwardTarget[]>([])
  const r8 = useR8T()
  const myId = useAuthStore((s) => s.userId)
  // "Message yourself" first (phone, 2 Dec: it wasn't offered, so nothing could be forwarded to your own notes).
  const all: ForwardTarget[] = useMemo(() => forwardTargets({
    myId, selfName: r8('r8.self.hint'),
    groups: (groups.data ?? []).map((g) => ({ id: g.id, name: g.name })),
    contacts: contacts.map((c) => ({ userId: c.userId, blocked: !!c.blocked, name: c.alias || c.displayName || tr('common.exiUser') }))
  }), [contacts, groups.data, tr, r8, myId])
  const shown = q.trim() ? all.filter((x) => x.name.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase())) : all
  const isOn = (x: ForwardTarget) => picked.some((p) => p.kind === x.kind && p.id === x.id)
  const toggle = (x: ForwardTarget) => setPicked((p) => isOn(x) ? p.filter((y) => !(y.kind === x.kind && y.id === x.id)) : (p.length >= limit ? (limit === 1 ? [x] : p) : [...p, x]))
  const close = () => { setPicked([]); setQ(''); onClose() }
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <Screen padded>
        <Row style={{ paddingVertical: t.spacing.md }}>
          <Txt size="xl" weight="800" style={{ flex: 1 }}>{par('par.forwardTo')}</Txt>
          <Txt size="sm" muted>{picked.length}/{limit}</Txt>
          <IconButton name="close" onPress={close} />
        </Row>
        <TextInput value={q} onChangeText={setQ} placeholder={tr('common.search')} placeholderTextColor={t.colors.textFaint} accessibilityLabel={tr('common.search')}
          style={{ color: t.colors.text, fontSize: t.font.md, backgroundColor: t.colors.surface, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 8 }} />
        <FlatList
          data={shown}
          keyExtractor={(x) => `${x.kind}:${x.id}`}
          renderItem={({ item }) => (
            <Pressable onPress={() => toggle(item)} accessibilityRole="checkbox" accessibilityState={{ checked: isOn(item) }} style={({ pressed }) => [{ paddingVertical: 10 }, pressed && { opacity: 0.6 }]}>
              <Row>
                <Avatar name={item.name} id={item.id} size={44} />
                <Txt weight="600" style={{ flex: 1 }} numberOfLines={1}>{item.name}</Txt>
                {item.kind === 'group' && <Ionicons name="people" size={16} color={t.colors.textFaint} />}
                <Ionicons name={isOn(item) ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={isOn(item) ? t.colors.primary : t.colors.textFaint} />
              </Row>
            </Pressable>
          )}
          ListEmptyComponent={<View style={{ paddingTop: 40, alignItems: 'center' }}><Txt faint>{tr('chat.noForwardContacts')}</Txt></View>}
        />
        {picked.length > 0 && (
          <Pressable onPress={() => { const p = picked; setPicked([]); setQ(''); onSend(p) }} accessibilityRole="button"
            style={{ marginVertical: 12, borderRadius: 14, paddingVertical: 14, alignItems: 'center', backgroundColor: t.colors.primary }}>
            <Txt weight="800" color="#fff">{par('par.send')} · {picked.map((p) => p.name).join(', ').slice(0, 60)}</Txt>
          </Pressable>
        )}
      </Screen>
    </Modal>
  )
}

/** Group composer: members matching what's typed after "@". */
export function MentionSuggestions({ members, query, onPick, onPickAll }: { members: { userId: string; name: string }[]; query: string; onPick: (m: { userId: string; name: string }) => void; onPickAll: () => void }) {
  const t = useTheme()
  const r23 = useRChat23T()
  const q = query.toLocaleLowerCase()
  const list = members.filter((m) => m.name.toLocaleLowerCase().includes(q)).slice(0, 6)
  // "@All" first (row 127): it notifies every member.
  const showAll = allMatches(q)
  if (list.length === 0 && !showAll) return null
  return (
    <View style={{ backgroundColor: t.colors.surface, borderTopWidth: 1, borderTopColor: t.colors.border, maxHeight: 240 }}>
      {showAll && (
        <Pressable onPress={onPickAll} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
          <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: t.colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="people" size={18} color={t.colors.primary} /></View>
          <View><Txt weight="700">{r23('rc23.mention.all')}</Txt><Txt size="xs" muted>{r23('rc23.mention.allHint')}</Txt></View>
        </Pressable>
      )}
      {list.map((m) => (
        <Pressable key={m.userId} onPress={() => onPick(m)} accessibilityRole="button" style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 10 }, pressed && { backgroundColor: t.colors.surfaceAlt }]}>
          <PeerAvatar name={m.name} id={m.userId} size={32} />
          <Txt weight="600">{m.name}</Txt>
        </Pressable>
      ))}
    </View>
  )
}
