/**
 * 5 Dec (owner, WhatsApp screenshot): the ⋮ menu on a status. My own status: Forward, Save, Share to Facebook,
 * Share to Instagram, Delete. Someone else's: Mute / Reshare as before, plus Forward / Save / Share only when
 * the author allowed sharing. Save only for photos and videos; "share to" only when there is something to hand
 * over (the media file, or the text of a text status).
 */
export type StatusMenuKey = 'forward' | 'save' | 'facebook' | 'instagram' | 'delete'
export function statusMenuKeys(s: { own: boolean; kind: string; hasMedia: boolean; hasText: boolean; sharingAllowed: boolean }): StatusMenuKey[] {
  if (!s.own && !s.sharingAllowed) return []
  const shareable = ((s.kind === 'image' || s.kind === 'video' || s.kind === 'voice') && s.hasMedia) || (s.kind === 'text' && s.hasText)
  const out: StatusMenuKey[] = []
  if (shareable) out.push('forward')
  if ((s.kind === 'image' || s.kind === 'video') && s.hasMedia) out.push('save')
  // Facebook / Instagram take photos and videos (not voice notes or bare text).
  if ((s.kind === 'image' || s.kind === 'video') && s.hasMedia) out.push('facebook', 'instagram')
  if (s.own) out.push('delete')
  return out
}

/** The reshare line must not show who posted the original (5 Dec: "no name or number"); only that it's a reshare. */
export const RESHARE_SHOWS_AUTHOR = false
