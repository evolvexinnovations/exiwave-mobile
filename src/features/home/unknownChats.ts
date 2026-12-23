/**
 * "Unknown" chip on Chats (pure; tested in test/phone-1202.test.ts): one-to-one chats with numbers that aren't
 * saved — no name from the phone's contacts and no ExiWave alias. Groups, circles and "Message yourself" never
 * count as unknown.
 */
export function isUnknownChat(c: { kind: string; peerId: string }, myId: string | null | undefined, savedName: (peerId: string) => string | null | undefined): boolean {
  if (c.kind !== 'direct') return false
  if (myId && c.peerId === myId) return false
  const n = savedName(c.peerId)
  return !n || !n.trim()
}
