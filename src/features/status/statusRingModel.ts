/**
 * 6 Dec (owner mockup: avatar status rings): in the chat list a person with a live status has a ring round their
 * photo — coloured while there's something I haven't seen, grey once I've seen it all; tapping the photo then
 * opens their status. Pure (tested in test/owner-1206.test.ts).
 */
export type Ring = 'unseen' | 'seen' | null
export function ringsByAuthor(authors: readonly { authorId: string; own: boolean; unseen: number }[]): Map<string, Exclude<Ring, null>> {
  const m = new Map<string, Exclude<Ring, null>>()
  for (const a of authors) if (!a.own) m.set(a.authorId.toLowerCase(), a.unseen > 0 ? 'unseen' : 'seen')
  return m
}
export function ringFor(rings: Map<string, Exclude<Ring, null>>, conv: { kind: string; peerId: string }, myId: string | null | undefined): Ring {
  if (conv.kind !== 'direct') return null
  const id = conv.peerId.toLowerCase()
  if (myId && id === myId.toLowerCase()) return null
  return rings.get(id) ?? null
}
