import { useState, memo } from 'react'
import { View, Pressable, Text, Image } from 'react-native'
import { LinearGradient } from 'expo-linear-gradient'
import { Txt, lineFactor } from '../../../ui/components'
import { useTheme, BRAND, FEATURE } from '../../../ui/theme'
import type { AssistantResult } from '../../../modules/types'
import { Orb } from './Orb'
import { Appear, Bars } from './motion'
import { EXI } from './exiTheme'
import { Ionicons } from '@expo/vector-icons'

/** One line of the Exi conversation. `at` is when it was added; older persisted turns have none. */
export interface Turn {
  id: string
  from: 'me' | 'exi'
  text: string
  at?: number
  result?: AssistantResult
  /** 8 Dec (owner): "no upload option in exi assistant" - a local file uri for a photo attached to
   * THIS question (never re-uploaded anywhere else; the server only ever sees the base64 sent once). */
  imageUri?: string
  /** 12 Dec: the id shared by a question and its answers (sent to the server), for "Clear this prompt". */
  exchangeId?: string
  /** Locally generated prompts (no server round trip). */
  local?: { kind: 'didntCatch' } | { kind: 'confirmHeard'; heard: string } | { kind: 'failed'; retry: { text: string; voice: boolean } | { confirm: string } }
}

const timeOf = (ms?: number) => (ms ? new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '')

/**
 * Markdown-lite for Exi's answers: **bold** runs and bullet lines ("- ", "* ", "• ", "1. ").
 * Anything else is shown as plain text, so an unexpected shape never renders as raw symbols.
 */
export function RichText({ text, color }: { text: string; color: string }) {
  const t = useTheme()
  const size = t.font.md
  const lineHeight = Math.round(size * (lineFactor() + 0.2))
  const lines = text.replace(/\r/g, '').split('\n')
  const blocks: { bullet: string | null; text: string }[] = []
  for (const raw of lines) {
    const m = /^\s*(?:([-*•])|(\d{1,2})[.)])\s+(.*)$/.exec(raw)
    if (m) blocks.push({ bullet: m[2] ? `${m[2]}.` : '•', text: m[3] })
    else if (raw.trim() === '') { if (blocks.length && blocks[blocks.length - 1].text !== '') blocks.push({ bullet: null, text: '' }) }
    else if (blocks.length && blocks[blocks.length - 1].bullet === null && blocks[blocks.length - 1].text !== '') blocks[blocks.length - 1].text += '\n' + raw
    else blocks.push({ bullet: null, text: raw })
  }
  while (blocks.length && blocks[blocks.length - 1].text === '') blocks.pop()
  const inline = (s: string) => s.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? <Text key={i} style={{ fontWeight: '700' }}>{part.slice(2, -2)}</Text> : <Text key={i}>{part}</Text>)
  const base = { color, fontSize: size, lineHeight, includeFontPadding: true as const }
  return (
    <View style={{ gap: 4 }}>
      {blocks.map((b, i) => b.text === '' ? <View key={i} style={{ height: 4 }} /> : b.bullet ? (
        <View key={i} style={{ flexDirection: 'row', gap: 8, paddingLeft: 2 }}>
          <Text style={[base, { minWidth: 14, textAlign: 'right', color: t.colors.textMuted }]}>{b.bullet}</Text>
          <Text selectable style={[base, { flexShrink: 1 }]}>{inline(b.text)}</Text>
        </View>
      ) : <Text key={i} selectable style={base}>{inline(b.text)}</Text>)}
    </View>
  )
}

/** The person's message: brand gradient, right-aligned, a short tail at the bottom right. */
/**
 * 18 Dec (owner: "no copy and edit option for prompts in Exi"): under each of my prompts, small Copy and Edit
 * buttons (Edit puts the prompt back in the field to change and send again); under Exi's answers, Copy.
 */
function BubbleActions({ items, align }: { items: { icon: 'copy-outline' | 'create-outline'; label: string; onPress: () => void }[]; align: 'flex-end' | 'flex-start' }) {
  return (
    <View style={{ flexDirection: 'row', gap: 4, alignSelf: align }}>
      {items.map((it) => (
        <Pressable key={it.icon} onPress={it.onPress} hitSlop={6} accessibilityRole="button" accessibilityLabel={it.label}
          style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, paddingHorizontal: 8, borderRadius: 14 }, pressed && { backgroundColor: EXI.surfaceRaised }]}>
          <Ionicons name={it.icon} size={15} color={EXI.muted} />
          <Txt size="xs" weight="600" color={EXI.muted}>{it.label}</Txt>
        </Pressable>
      ))}
    </View>
  )
}

export const UserBubble = memo(function UserBubble({ turn, animate, selected, onSelect, onTap, onCopy, onEdit, labels }: { turn: Turn; animate: boolean; selected?: boolean; onSelect?: () => void; onTap?: () => void; onCopy?: () => void; onEdit?: () => void; labels?: { copy: string; edit: string } }) {
  const t = useTheme()
  const [stamp0, setStamp] = useState(false)
  const stamp = stamp0 || !!selected
  return (
    <Appear animate={animate} style={{ alignItems: 'flex-end', gap: 3 }}>
      {/* 12 Dec: press and hold selects this prompt (its question + answer) for "Clear this prompt". */}
      <Pressable onLongPress={() => (onSelect ? onSelect() : setStamp((s) => !s))} onPress={onTap} delayLongPress={250} accessibilityRole="text" accessibilityLabel={turn.text} accessibilityState={{ selected: !!selected }}
        style={{ maxWidth: '82%', borderRadius: 20, borderBottomRightRadius: 6, overflow: 'hidden', borderWidth: selected ? 2 : 0, borderColor: EXI.electric }}>
        <LinearGradient colors={EXI.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ paddingHorizontal: turn.imageUri ? 6 : 16, paddingVertical: turn.imageUri ? 6 : 10, gap: 6 }}>
          {!!turn.imageUri && <Image source={{ uri: turn.imageUri }} style={{ width: 180, height: 180, borderRadius: 14 }} resizeMode="cover" />}
          {!!turn.text && <Txt color="#fff" style={{ lineHeight: Math.round(t.font.md * (lineFactor() + 0.15)), paddingHorizontal: turn.imageUri ? 10 : 0, paddingBottom: turn.imageUri ? 4 : 0 }}>{turn.text}</Txt>}
        </LinearGradient>
      </Pressable>
      {stamp && !!turn.at && <Txt size="xs" color={EXI.faint} style={{ marginRight: 6 }}>{timeOf(turn.at)}</Txt>}
      {!!turn.text && labels && (onCopy || onEdit) && (
        <BubbleActions align="flex-end" items={[
          ...(onCopy ? [{ icon: 'copy-outline' as const, label: labels.copy, onPress: onCopy }] : []),
          ...(onEdit ? [{ icon: 'create-outline' as const, label: labels.edit, onPress: onEdit }] : [])
        ]} />
      )}
    </Appear>
  )
})

/**
 * Exi's reply: a small orb beside a card-surface bubble whose tail points up toward the orb (chat
 * bubbles in the rest of the app tail at the bottom, so Exi reads as kin, not a contact).
 * `speaking` shows small bars under the orb while this reply is being read aloud.
 */
export function ExiBubble({ turn, animate, speaking, children, selected, onSelect, onTap, onCopy, copyLabel }: { turn: Turn; animate: boolean; speaking?: boolean; children?: React.ReactNode; selected?: boolean; onSelect?: () => void; onTap?: () => void; onCopy?: () => void; copyLabel?: string }) {
  const t = useTheme()
  const [stamp0, setStamp] = useState(false)
  const stamp = stamp0 || !!selected
  const failed = turn.local?.kind === 'failed'
  return (
    <Appear animate={animate} style={{ alignSelf: 'stretch', gap: 3 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingRight: '8%' }}>
        <View style={{ alignItems: 'center', gap: 4, width: 28 }}>
          <Orb size={28} mood={speaking ? 'speaking' : 'idle'} />
          {speaking && <Bars active color={FEATURE.exi} height={10} width={2} gap={2} />}
        </View>
        {/* flexShrink, never flex:1 — inside a shrink-wrapped row flex:1 means flexBasis 0 and the
            bubble collapses to its padding (text wrapped one character per line). */}
        <Pressable onLongPress={() => (onSelect ? onSelect() : setStamp((s) => !s))} onPress={onTap} delayLongPress={250} accessibilityRole="text" accessibilityLabel={turn.text} accessibilityState={{ selected: !!selected }}
          style={{ flexShrink: 1, minWidth: 56, backgroundColor: EXI.surfaceSolid, borderRadius: 18, borderTopLeftRadius: 6, paddingHorizontal: 14, paddingVertical: 10, borderWidth: selected ? 2 : 1, borderColor: selected ? EXI.electric : failed ? t.colors.danger : EXI.hairline, gap: 10 }}>
          <RichText text={turn.text} color={EXI.text} />
          {children}
        </Pressable>
      </View>
      {stamp && !!turn.at && <Txt size="xs" color={EXI.faint} style={{ marginLeft: 36 + 6 }}>{timeOf(turn.at)}</Txt>}
      {!!turn.text && !turn.local && onCopy && copyLabel && (
        <View style={{ marginLeft: 36 - 8 }}><BubbleActions align="flex-start" items={[{ icon: 'copy-outline', label: copyLabel, onPress: onCopy }]} /></View>
      )}
    </Appear>
  )
}
