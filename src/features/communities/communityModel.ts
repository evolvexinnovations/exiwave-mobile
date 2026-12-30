// Pure rules for the community screens (TC-247). The server enforces every one of these; the app only uses
// them to decide what to show, so a hidden button is never the only protection.

export type CommunityRole = 'OWNER' | 'ADMIN' | 'MODERATOR' | 'MEMBER'

const RANK: Record<CommunityRole, number> = { OWNER: 3, ADMIN: 2, MODERATOR: 1, MEMBER: 0 }

/** Owner or admin: create groups, edit the community's details, images and roles. */
export function isCommunityAdmin(role: CommunityRole | null | undefined): boolean {
  return role === 'OWNER' || role === 'ADMIN'
}
/** Owner, admin or moderator: sees every member, invites, posts announcements. */
export function isCommunityStaff(role: CommunityRole | null | undefined): boolean {
  return isCommunityAdmin(role) || role === 'MODERATOR'
}
export const canCreateGroup = isCommunityAdmin
export const canEditCommunity = isCommunityAdmin
export const canPostAnnouncement = isCommunityStaff

/** Edit / delete an announcement: admins any; moderators their own. */
export function canChangeAnnouncement(role: CommunityRole | null | undefined, isAuthor: boolean): boolean {
  return isCommunityAdmin(role) || (role === 'MODERATOR' && isAuthor)
}
export const canPinAnnouncement = isCommunityStaff

/** May `me` act on `target` (remove, change role)? Moderators: ordinary members only; admins: lower ranks; owner: everyone else. */
export function canManageMember(me: CommunityRole | null | undefined, target: CommunityRole): boolean {
  if (!isCommunityStaff(me) || target === 'OWNER') return false
  if (me === 'MODERATOR') return target === 'MEMBER'
  return RANK[me!] > RANK[target]
}

/** Roles `me` may give `target` (never the one it already has). The owner may hand over ownership. */
export function roleChoices(me: CommunityRole | null | undefined, target: CommunityRole): CommunityRole[] {
  if (me === 'OWNER' && target !== 'OWNER') return (['ADMIN', 'MODERATOR', 'MEMBER', 'OWNER'] as CommunityRole[]).filter((r) => r !== target)
  if (me === 'ADMIN' && (target === 'MODERATOR' || target === 'MEMBER')) return (['MODERATOR', 'MEMBER'] as CommunityRole[]).filter((r) => r !== target)
  return []
}

/** Staff first (owner, admins, moderators), then by name. */
export function sortMembers<T extends { role: CommunityRole; displayName: string }>(list: T[]): T[] {
  return list.slice().sort((a, b) => RANK[b.role] - RANK[a.role] || a.displayName.localeCompare(b.displayName))
}

// ---- the create / edit form ----

export const NAME_MAX = 100
export const DESCRIPTION_MAX = 500
export const INFO_MAX = 1000
export const RULES_MAX = 2000

/** Optional categories (general, not verification sectors — choosing one grants nothing). */
export const CATEGORIES = ['TECHNOLOGY', 'EDUCATION', 'BUSINESS', 'JOBS', 'GOVERNMENT', 'HEALTH', 'SPORTS', 'ARTS', 'NEIGHBOURHOOD', 'FAMILY', 'FRIENDS', 'OTHER'] as const
export type Category = (typeof CATEGORIES)[number]

export type FormInput = { name: string; description: string; hasAvatar: boolean; hasCover: boolean; website?: string }
export type FormProblem = 'name' | 'description' | 'avatar' | 'cover' | 'website'

/**
 * What is still missing before Create. 3 Dec (owner): only the name is required — photo, cover and description
 * were required since TC-247 and people were stopped by them; the server never required them.
 */
export function formProblems(f: FormInput): FormProblem[] {
  const out: FormProblem[] = []
  if (!f.name.trim() || f.name.trim().length > NAME_MAX) out.push('name')
  if (f.description.trim().length > DESCRIPTION_MAX) out.push('description')
  if (f.website && f.website.trim() && !websiteOk(f.website)) out.push('website')
  return out
}

/**
 * Same rule as the server (CircleService.websiteOk), 3 Dec: host labels of letters in any script, digits and
 * hyphens, then an ending of 2+ letters or a punycode xn-- ending; optional trailing dot, port and path.
 * Still refuses spaces, a missing dot and other schemes (javascript:, data:, ftp:).
 */
const LABEL = '[a-z0-9\u00a1-\uffff](?:[a-z0-9\u00a1-\uffff-]{0,62}[a-z0-9\u00a1-\uffff])?'
const WEBSITE = new RegExp(`^https?://(?:${LABEL}\\.)+(?:[a-z\u00a1-\uffff]{2,63}|xn--[a-z0-9-]{1,59})\\.?(?::[0-9]{1,5})?(?:[/?#]\\S*)?$`, 'i')
export function websiteOk(w: string): boolean {
  const v = normalizeWebsite(w)
  return v === '' || WEBSITE.test(v)
}
export function normalizeWebsite(w: string): string {
  const v = w.trim()
  if (!v) return ''
  return /^https?:\/\//i.test(v) ? v : `https://${v}`
}

// ---- groups tab ----

export type GroupAction = 'open' | 'join' | 'requested'
export function groupAction(g: { member: boolean; state?: 'JOINED' | 'REQUESTED' | 'NONE' }): GroupAction {
  if (g.member || g.state === 'JOINED') return 'open'
  return g.state === 'REQUESTED' ? 'requested' : 'join'
}

/** Pinned first (latest pin on top), then newest — same order as the server, for optimistic updates. */
export function orderAnnouncements<T extends { pinnedAt?: string | null; createdAt: string }>(list: T[]): T[] {
  return list.slice().sort((a, b) => {
    const ap = a.pinnedAt ? 1 : 0, bp = b.pinnedAt ? 1 : 0
    if (ap !== bp) return bp - ap
    if (a.pinnedAt && b.pinnedAt && a.pinnedAt !== b.pinnedAt) return b.pinnedAt.localeCompare(a.pinnedAt)
    return b.createdAt.localeCompare(a.createdAt)
  })
}

/** "1.2k" style counts for cards. */
export function compactCount(n: number): string {
  if (n < 1000) return String(n)
  if (n < 10_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`
  return `${Math.round(n / 1000)}k`
}

/**
 * The "Owner" line in a community's About tab (phone, 1 Dec: it showed "—" to the owner). The owner sees
 * "You"; others see the owner as the app names people everywhere (saved name / phone number, via
 * useDisplayName), else the server's name, else "—".
 */
export function ownerLabel(o: { ownerId?: string | null; ownerName?: string | null }, role: CommunityRole, myId: string | null, looked: string | null | undefined, you: string): string {
  if (role === 'OWNER' || (!!myId && o.ownerId === myId)) return you
  return (o.ownerId ? looked?.trim() : '') || o.ownerName?.trim() || '—'
}

/**
 * Members tab on a server without `/members/page` (phone, 1 Dec: "Couldn't load communities" on Members). The
 * older `/members` list is searched and paged here instead, owners/admins first, like the newer server does.
 */
export function pageMembersLocally<M extends { displayName?: string | null; role: string }>(all: M[], q: string, page: number, size: number): { items: M[]; page: number; size: number; totalItems: number; hasNext: boolean; memberCount: number; fullList: boolean } {
  const rank: Record<string, number> = { OWNER: 3, ADMIN: 2, MODERATOR: 1, MEMBER: 0 }
  const needle = q.trim().toLowerCase()
  const list = all
    .filter((m) => !needle || (m.displayName ?? '').toLowerCase().includes(needle))
    .sort((a, b) => (rank[b.role] ?? 0) - (rank[a.role] ?? 0) || (a.displayName ?? '').toLowerCase().localeCompare((b.displayName ?? '').toLowerCase()))
  const sz = Math.min(Math.max(size, 1), 100)
  const p = Math.max(page, 0)
  const from = Math.min(p * sz, list.length)
  const to = Math.min(from + sz, list.length)
  return { items: list.slice(from, to), page: p, size: sz, totalItems: list.length, hasNext: to < list.length, memberCount: all.length, fullList: true }
}

/** The server doesn't know `/members/page` (older deploy): 404, 405, or 400 when "page" is read as a member id. */
export function missingEndpoint(status: number | null | undefined): boolean {
  return status === 404 || status === 405 || status === 400
}
