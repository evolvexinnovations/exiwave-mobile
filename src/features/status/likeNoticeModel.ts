// Pure (no React Native): wording and matching for "Neetha liked your status" (tester row 33).

export type LikeNoticeData = { type?: unknown; statusId?: unknown; likerId?: unknown; local?: unknown }

/** One banner per status + liker: the realtime frame, the push and its silent companion all land on the same id. */
export function likeNoticeId(statusId: string, likerId: string): string {
  return `slike:${statusId}:${likerId}`
}

/** "{name} liked your status", with a neutral word when no name is known at all. */
export function likeNoticeBody(template: string, name: string | null | undefined, someone: string): string {
  const who = (name ?? '').trim() || someone
  return template.replace('{name}', who)
}

/** The server's own generic "Someone liked your status." banner for this like (not the one the app raised). */
export function isGenericLikeBanner(d: LikeNoticeData | null | undefined, likerId: string, statusId: string | null): boolean {
  if (!d || d.type !== 'status.like' || d.local === '1') return false
  if (d.likerId !== likerId) return false
  return !statusId || !d.statusId || d.statusId === statusId
}
