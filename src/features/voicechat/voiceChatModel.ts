/**
 * Group voice chats (contract §2): drop-in audio rooms inside a group. Pure helpers (unit-tested).
 */
export const VOICE_CHAT_STARTED = 'group.voicechat.started'
export const MAX_VOICE_PARTICIPANTS = 32

/** Should a `group.voicechat.started` frame/push raise the (non-ringing) banner on this phone? */
export function bannerFor(data: Record<string, unknown> | null | undefined, myId: string | null | undefined, current: string | null): { groupId: string; startedBy: string } | null {
  const groupId = typeof data?.groupId === 'string' ? data.groupId : ''
  const startedBy = typeof data?.startedBy === 'string' ? data.startedBy : ''
  if (!groupId) return null
  if (myId && startedBy === myId) return null      // I started it
  if (current === groupId) return null            // already in it
  return { groupId, startedBy }
}

/** "Asha is talking" / "Asha and 2 others are talking" / nobody. Me first-class: shown as `you`. */
export function talkingLine(speakers: string[], myId: string | null | undefined, nameOf: (id: string) => string, you: string): { key: 'none' | 'one' | 'many'; name: string; n: number } {
  const uniq = [...new Set(speakers.filter(Boolean))]
  if (uniq.length === 0) return { key: 'none', name: '', n: 0 }
  // Others before me: "Ravi and 1 other" reads better than "You and 1 other".
  const sorted = [...uniq.filter((x) => x !== myId), ...uniq.filter((x) => x === myId)]
  const first = sorted[0] === myId ? you : nameOf(sorted[0])
  return uniq.length === 1 ? { key: 'one', name: first, n: 0 } : { key: 'many', name: first, n: uniq.length - 1 }
}

/** Participants for the bar: me included once, server order otherwise. */
export function withMe(participants: string[], myId: string | null | undefined): string[] {
  const list = [...new Set(participants.filter(Boolean))]
  if (myId && !list.includes(myId)) list.push(myId)
  return list
}
