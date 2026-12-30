// Pure (no React Native imports) so tests can load it.
/** The calls that belong to a chat: with that person, or in that group (null for anything else). */
export function callTargetOfKey(key: string): { peerId: string } | { groupId: string } | null {
  if (key.startsWith('direct:') && key.length > 7) return { peerId: key.slice(7) }
  if (key.startsWith('group:') && key.length > 6) return { groupId: key.slice(6) }
  return null
}
