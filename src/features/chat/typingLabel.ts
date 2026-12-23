// Pure typing-indicator text (no React Native) so it can be unit-tested.
export type TypingEntry = { kind: 'typing' | 'recording'; until: number }

/**
 * "Bala is typing…", "Bala and Ravi are typing…", "3 people are typing…", "Bala is recording a voice
 * message…". Expired entries are ignored. In direct chats pass `direct` to get just "typing…".
 */
export function typingLabel(entries: Record<string, TypingEntry>, nameOf: (id: string) => string, now: number,
  words: { isTyping: string; areTyping: string; peopleTyping: string; isRecording: string; and: string }, direct = false): string | null {
  const live = Object.entries(entries).filter(([, e]) => e.until > now)
  if (live.length === 0) return null
  const recording = live.filter(([, e]) => e.kind === 'recording')
  const typing = live.filter(([, e]) => e.kind === 'typing')
  if (direct) return recording.length ? words.isRecording : words.isTyping
  if (recording.length === 1 && typing.length === 0) return `${first(nameOf(recording[0][0]))} ${words.isRecording}`
  const all = [...typing, ...recording]
  if (all.length === 1) return `${first(nameOf(all[0][0]))} ${words.isTyping}`
  if (all.length === 2) return `${first(nameOf(all[0][0]))} ${words.and} ${first(nameOf(all[1][0]))} ${words.areTyping}`
  return `${all.length} ${words.peopleTyping}`
}

function first(name: string): string { return (name || '').trim().split(/\s+/)[0] || name }

/**
 * TC-260: who the floating indicator shows — live entries of OTHER people only (never this user's own other phone),
 * and whether everyone shown is recording rather than typing. Null when nobody is.
 */
export function overlayTypers(entries: Record<string, TypingEntry>, myId: string | null | undefined, now: number): { entries: Record<string, TypingEntry>; kind: 'typing' | 'recording' } | null {
  const live = Object.entries(entries).filter(([uid, e]) => e.until > now && uid !== myId)
  if (live.length === 0) return null
  return { entries: Object.fromEntries(live), kind: live.every(([, e]) => e.kind === 'recording') ? 'recording' : 'typing' }
}

/** Lost STOP events: an entry never lives longer than this, whatever the frame asked for. */
export const TYPING_MAX_MS = 15_000
export function typingUntil(ttlMs: number | undefined, now: number): number {
  return now + Math.min(Math.max(ttlMs ?? 6000, 1000), TYPING_MAX_MS)
}

/** How long the indicator lingers after the last entry ends, so a quick STOP → TYPING doesn't flicker it. */
export const TYPING_HIDE_GRACE_MS = 350
