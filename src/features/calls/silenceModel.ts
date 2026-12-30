/**
 * "Silence unknown callers" (WhatsApp): a 1:1 call from someone who is in neither your ExiWave contacts
 * nor your phone's address book doesn't ring and gets no full-screen alert; it shows in Calls as
 * "Silenced". Pure decision (unit-tested).
 *
 * `known` is null while the contact list hasn't loaded yet: then we never silence, so a cold start
 * from a push can't swallow a call from a friend.
 */
export function shouldSilence(input: { enabled: boolean; callerId: string | null | undefined; isGroup: boolean; myId?: string | null; known: ReadonlySet<string> | null }): boolean {
  if (!input.enabled || input.isGroup || !input.callerId) return false
  if (input.known === null) return false
  if (input.myId && input.callerId === input.myId) return false
  return !input.known.has(input.callerId)
}

/** Keep the most recent N silenced call ids (newest first, no duplicates). */
export function rememberSilenced(list: string[], callId: string, max = 200): string[] {
  return [callId, ...list.filter((x) => x !== callId)].slice(0, max)
}
