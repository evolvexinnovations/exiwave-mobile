// Pure (no React Native): the "typing…" line that replaces the last message in a chat-list row.
import type { TypingEntry } from '../chat/typingLabel'

export type ListTypingWords = { typing: string; recording: string; nameTyping: string; nameRecording: string; peopleTyping: string }

/**
 * What the row shows while someone types (or records) in that chat, or null when nobody does.
 * Direct chats: just "typing" / "recording audio". Groups: "Bala is typing", or "3 people are typing".
 * A person whose name we don't know yet doesn't produce "  is typing": it falls back to the plain word.
 * Expired entries (server TTL passed, connection lost) never show. The dots are drawn by the row.
 */
export function listTypingText(entries: Record<string, TypingEntry> | undefined, isGroup: boolean, nameOf: (userId: string) => string, now: number | undefined, w: ListTypingWords): { text: string; kind: 'typing' | 'recording' } | null {
  const at = now ?? Date.now()
  const live = Object.entries(entries ?? {}).filter(([, e]) => e.until > at)
  if (live.length === 0) return null
  const recordingOnly = live.every(([, e]) => e.kind === 'recording')
  const kind: 'typing' | 'recording' = recordingOnly ? 'recording' : 'typing'
  if (!isGroup) return { text: recordingOnly ? w.recording : w.typing, kind }
  if (live.length > 1) return { text: w.peopleTyping.replace('{n}', String(live.length)), kind: 'typing' }
  const name = firstName(nameOf(live[0][0]))
  if (!name) return { text: recordingOnly ? w.recording : w.typing, kind }
  return { text: (recordingOnly ? w.nameRecording : w.nameTyping).replace('{name}', name), kind }
}

function firstName(name: string): string {
  const n = (name || '').trim()
  // A phone number is shown whole ("+91 98…" split on spaces would leave just "+91").
  if (/^\+?[\d\s()-]+$/.test(n)) return n
  return n.split(/\s+/)[0] || ''
}
