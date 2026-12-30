/**
 * 23 Dec (owner mockups: Circle settings, Group settings, Channels settings). Pure model — no react-native
 * imports; tested in test/owner-1223-spaces.test.ts.
 *
 * What is kept where:
 * - On the server (account-wide): notification switches, who can add me to groups (+ "except"), channel category /
 *   who can find / who can follow, blocked channels.
 * - On this phone (like WhatsApp's chat settings): default view, sort, list/card, member count, media auto-download,
 *   notification tone and vibration, channel preview filters (content preferences).
 */

export type Space = 'groups' | 'circles' | 'channels'
export type AutoDl = 'wifi' | 'wifiMobile' | 'never'
export type Display = 'list' | 'card'
export type SpaceTone = 'default' | 'personal' | 'group' | 'community' | 'soft' | 'none'

export type GroupPrefs = { view: 'all' | 'unread' | 'favorites'; sort: 'recent' | 'newest' | 'az'; display: Display; showMembers: boolean; autoDl: AutoDl; tone: SpaceTone; vibrate: boolean }
export type CirclePrefs = { view: 'mine' | 'all'; sort: 'recent' | 'az'; display: Display; autoDl: AutoDl; tone: SpaceTone; vibrate: boolean }
export type ChannelPrefs = { view: 'following' | 'find'; sort: 'updated' | 'followers' | 'az'; display: Display; autoDl: AutoDl; tone: SpaceTone; vibrate: boolean; categories: ChannelCat[]
  /** Who can find / follow the channels I own (also applied to each owned channel on the server). */
  find: 'EVERYONE' | 'CONTACTS' | 'NOBODY'; follow: 'EVERYONE' | 'CONTACTS' | 'INVITE' }
export type SpacePrefs = { groups: GroupPrefs; circles: CirclePrefs; channels: ChannelPrefs }

/** Content Preferences tiles (the server knows a few more: BUSINESS, EDUCATION, LIFESTYLE, OTHER). */
export const CHANNEL_CATS = ['TECH', 'NEWS', 'SPORTS', 'MOVIES', 'MUSIC', 'COMEDY'] as const
export type ChannelCat = typeof CHANNEL_CATS[number]
export const CREATE_CATS = ['TECH', 'NEWS', 'SPORTS', 'MOVIES', 'MUSIC', 'COMEDY', 'BUSINESS', 'EDUCATION', 'LIFESTYLE', 'OTHER'] as const

/**
 * Defaults keep today's behaviour: media still follows Settings → Storage and data ("Wi-Fi & mobile data" adds no
 * extra limit), tones and vibration as before, every channel category shown.
 */
export const DEFAULT_SPACE_PREFS: SpacePrefs = {
  groups: { view: 'all', sort: 'recent', display: 'list', showMembers: true, autoDl: 'wifiMobile', tone: 'default', vibrate: true },
  circles: { view: 'mine', sort: 'recent', display: 'card', autoDl: 'wifiMobile', tone: 'default', vibrate: true },
  channels: { view: 'following', sort: 'updated', display: 'list', autoDl: 'wifiMobile', tone: 'default', vibrate: true, categories: [...CHANNEL_CATS], find: 'EVERYONE', follow: 'EVERYONE' }
}

const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback)
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback)
const AUTO: AutoDl[] = ['wifi', 'wifiMobile', 'never']
const DISPLAY: Display[] = ['list', 'card']
const TONES: SpaceTone[] = ['default', 'personal', 'group', 'community', 'soft', 'none']

/** Values read back from storage are checked; anything unknown falls back to the default. */
export function sanitizeSpacePrefs(v: unknown): SpacePrefs {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<Record<Space, Record<string, unknown>>>
  const g = o.groups ?? {}, c = o.circles ?? {}, ch = o.channels ?? {}
  const D = DEFAULT_SPACE_PREFS
  const cats = Array.isArray(ch.categories) ? (ch.categories as unknown[]).filter((x): x is ChannelCat => CHANNEL_CATS.includes(x as ChannelCat)) : D.channels.categories
  return {
    groups: { view: pick(g.view, ['all', 'unread', 'favorites'], D.groups.view), sort: pick(g.sort, ['recent', 'newest', 'az'], D.groups.sort), display: pick(g.display, DISPLAY, D.groups.display),
      showMembers: bool(g.showMembers, D.groups.showMembers), autoDl: pick(g.autoDl, AUTO, D.groups.autoDl), tone: pick(g.tone, TONES, 'default'), vibrate: bool(g.vibrate, true) },
    circles: { view: pick(c.view, ['mine', 'all'], D.circles.view), sort: pick(c.sort, ['recent', 'az'], D.circles.sort), display: pick(c.display, DISPLAY, D.circles.display),
      autoDl: pick(c.autoDl, AUTO, D.circles.autoDl), tone: pick(c.tone, TONES, 'default'), vibrate: bool(c.vibrate, true) },
    channels: { view: pick(ch.view, ['following', 'find'], D.channels.view), sort: pick(ch.sort, ['updated', 'followers', 'az'], D.channels.sort), display: pick(ch.display, DISPLAY, D.channels.display),
      autoDl: pick(ch.autoDl, AUTO, D.channels.autoDl), tone: pick(ch.tone, TONES, 'default'), vibrate: bool(ch.vibrate, true), categories: [...new Set(cats)],
      find: pick(ch.find, ['EVERYONE', 'CONTACTS', 'NOBODY'], 'EVERYONE'), follow: pick(ch.follow, ['EVERYONE', 'CONTACTS', 'INVITE'], 'EVERYONE') }
  }
}

/** Which space a chat belongs to: a circle's chats are Circles, other group chats Groups, 1:1 chats none. */
export function spaceOfChat(chatKey: string | undefined, circleChatIds: readonly string[]): Space | null {
  if (!chatKey || !chatKey.startsWith('group:')) return null
  return circleChatIds.includes(chatKey.slice(6)) ? 'circles' : 'groups'
}

/**
 * The space's auto-download rule on top of Settings → Storage and data: "Never" stops it, "Wi-Fi only" stops it
 * on mobile data, "Wi-Fi & mobile data" leaves the per-type rules as they are.
 */
export function spaceAllowsAutoDownload(rule: AutoDl | undefined, network: 'wifi' | 'cellular' | 'none' | string): boolean {
  if (!rule || rule === 'wifiMobile') return true
  if (rule === 'never') return false
  return network === 'wifi'
}

/** Sort for the Groups tab. `lastAt` = last message time; `createdAt` = when the group was made. */
export function sortGroups<T extends { name: string; lastAt?: string | null; createdAt?: string | null }>(list: readonly T[], sort: GroupPrefs['sort']): T[] {
  const out = [...list]
  if (sort === 'az') return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  if (sort === 'newest') return out.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
  return out.sort((a, b) => (b.lastAt ?? b.createdAt ?? '').localeCompare(a.lastAt ?? a.createdAt ?? ''))
}

export function sortCircles<T extends { name: string; lastAt?: string | null }>(list: readonly T[], sort: CirclePrefs['sort']): T[] {
  const out = [...list]
  if (sort === 'az') return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  return out.sort((a, b) => (b.lastAt ?? '').localeCompare(a.lastAt ?? ''))
}

export function sortChannels<T extends { name: string; followers: number; lastPostAt?: string | null; createdAt?: string }>(list: readonly T[], sort: ChannelPrefs['sort']): T[] {
  const out = [...list]
  if (sort === 'az') return out.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  if (sort === 'followers') return out.sort((a, b) => b.followers - a.followers)
  return out.sort((a, b) => (b.lastPostAt ?? b.createdAt ?? '').localeCompare(a.lastPostAt ?? a.createdAt ?? ''))
}

/** Find Channels: null = no filter (every category picked, or none — showing nothing would look broken). */
export function categoryFilter(cats: readonly string[]): string[] | null {
  if (cats.length === 0 || cats.length >= CHANNEL_CATS.length) return null
  return [...cats]
}

export type MediaType = 'photos' | 'videos' | 'documents' | 'other'

/** Storage Usage rows: photos, videos, documents, everything else (voice notes, stickers, files without a type). */
export function mediaTypeOf(mime: string | undefined, fileName?: string): MediaType {
  const m = (mime ?? '').toLowerCase()
  if (m.startsWith('image/')) return 'photos'
  if (m.startsWith('video/')) return 'videos'
  const ext = (fileName ?? '').toLowerCase().split('.').pop() ?? ''
  if (m === 'application/pdf' || m.startsWith('text/') || m.includes('word') || m.includes('excel') || m.includes('spreadsheet') || m.includes('presentation') || m.includes('powerpoint')
    || ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'rtf', 'odt'].includes(ext)) return 'documents'
  return 'other'
}

export type Breakdown = Record<MediaType, number> & { total: number }

export function breakdown(files: readonly { mime?: string; fileName?: string; bytes: number }[]): Breakdown {
  const b: Breakdown = { photos: 0, videos: 0, documents: 0, other: 0, total: 0 }
  for (const f of files) { if (f.bytes > 0) { b[mediaTypeOf(f.mime, f.fileName)] += f.bytes; b.total += f.bytes } }
  return b
}

/** Whole per cent of `part` in `all` (0 when there is nothing yet). */
export function percentOf(part: number, all: number): number {
  return all > 0 ? Math.min(100, Math.round((part / all) * 100)) : 0
}

/** "Who can add me to groups": the 4 choices on the screen ↔ the server's setting + the "except" list. */
export type GroupAddChoice = 'EVERYONE' | 'CONTACTS' | 'CONTACTS_EXCEPT' | 'NOBODY'
export function groupAddChoice(visibility: string | undefined, exceptions: number): GroupAddChoice {
  if (visibility === 'CONTACTS') return exceptions > 0 ? 'CONTACTS_EXCEPT' : 'CONTACTS'
  if (visibility === 'NOBODY') return 'NOBODY'
  return 'EVERYONE'
}


/** A channel's share link; invite-only channels carry the code so the link lets people follow. */
export function channelLink(base: string, id: string, inviteCode?: string | null): string {
  return inviteCode ? `${base}/channel/${id}?code=${encodeURIComponent(inviteCode)}` : `${base}/channel/${id}`
}

/**
 * Notification Sound + Vibration of a space as per-chat style settings (null = the app's normal channel). Channels
 * keep the community sound for "ExiWave Tone". The channel id comes from contacts/contactNotifyModel.channelSpec.
 */
export function spaceNotify(p: { tone: SpaceTone; vibrate: boolean }, space: Space): { tone: SpaceTone; ringtone: 'default'; vibrate: 'default' | 'off' } | null {
  if (p.tone === 'default' && p.vibrate) return null
  const tone: SpaceTone = p.tone === 'default' && space === 'channels' ? 'community' : p.tone
  return { tone, ringtone: 'default', vibrate: p.vibrate ? 'default' : 'off' }
}

/** What the Privacy page shows: my owned channels' setting when they all agree, else my saved choice. */
export function ownedPrivacy<T extends { myRole: string | null; closedAt?: string | null; discoverable?: string; followPolicy?: string }>(mine: readonly T[], saved: { find: ChannelPrefs['find']; follow: ChannelPrefs['follow'] }): { find: ChannelPrefs['find']; follow: ChannelPrefs['follow']; owned: number } {
  const owned = mine.filter((c) => c.myRole === 'OWNER' && !c.closedAt)
  const one = <K extends 'discoverable' | 'followPolicy'>(k: K): string | null => { const vs = [...new Set(owned.map((c) => c[k] ?? 'EVERYONE'))]; return vs.length === 1 ? vs[0]! : null }
  return { find: (one('discoverable') as ChannelPrefs['find'] | null) ?? saved.find, follow: (one('followPolicy') as ChannelPrefs['follow'] | null) ?? saved.follow, owned: owned.length }
}

/** Create Channel → Public uses my saved "who can find / follow" (never the private-only values); Private = link only. */
export function createPrivacy(choice: 'public' | 'private', saved: { find: ChannelPrefs['find']; follow: ChannelPrefs['follow'] }): { discoverable: ChannelPrefs['find']; followPolicy: ChannelPrefs['follow'] } {
  if (choice === 'private') return { discoverable: 'NOBODY', followPolicy: 'INVITE' }
  return { discoverable: saved.find === 'NOBODY' ? 'EVERYONE' : saved.find, followPolicy: saved.follow === 'INVITE' ? 'EVERYONE' : saved.follow }
}
