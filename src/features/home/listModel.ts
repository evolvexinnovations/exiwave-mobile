// Pure (no React Native): chat-list, header, connectivity and New Chat helpers for the 16 Nov tester round.

// ---------------------------------------------------------------- 72: the home header on narrow phones

export type HeaderLayout = { button: number; icon: number; gap: number; logo: number; title: number; showBusiness: boolean }

/** Header configurations from roomy to tight. */
const HEADER_STEPS: HeaderLayout[] = [
  { button: 40, icon: 20, gap: 8, logo: 36, title: 26, showBusiness: true },
  { button: 38, icon: 19, gap: 6, logo: 34, title: 25, showBusiness: true },
  { button: 36, icon: 19, gap: 6, logo: 32, title: 24, showBusiness: false },
  { button: 34, icon: 18, gap: 4, logo: 30, title: 22, showBusiness: false },
  { button: 32, icon: 17, gap: 3, logo: 28, title: 20, showBusiness: false }
]
/** "ExiWave" in the bold header font is about 4.4 × the font size wide (plus a little letter spacing slack). */
export const TITLE_EM = 4.4
const SIDE_PADDING = 32 // 16 dp gutters
const TITLE_MARGIN = 4

/** Width taken by everything except the title (logo, buttons, gaps, gutters). */
export function headerFixedWidth(l: HeaderLayout): number {
  const buttons = l.showBusiness ? 4 : 3 // search, (business), new chat, menu
  return SIDE_PADDING + l.logo + TITLE_MARGIN + buttons * l.button + (buttons + 1) * l.gap
}

/**
 * The roomiest header whose title still fits on one line at this screen width (dp). The Businesses
 * shortcut is dropped first on narrow phones (it stays in the ⋮ menu), then the icons shrink. The title
 * also keeps numberOfLines=1 + adjustsFontSizeToFit as the last guard (large system font sizes).
 */
export function headerLayout(width: number): HeaderLayout {
  for (const l of HEADER_STEPS) if (width - headerFixedWidth(l) >= l.title * TITLE_EM) return l
  return HEADER_STEPS[HEADER_STEPS.length - 1]
}

// ---------------------------------------------------------------- 45/46: ticks on MY last message

export type ListTick = 'sending' | 'sent' | 'delivered' | 'read' | 'failed'

/** The tick drawn before the preview of my own last message (WhatsApp), or null (theirs / deleted / a system line). */
export function listTickFor(last: { fromMe: boolean; state: ListTick; deleted?: boolean; body?: { kind?: string } } | null | undefined): ListTick | null {
  if (!last || !last.fromMe || last.deleted) return null
  if (last.body?.kind === 'system') return null
  return last.state
}

// ---------------------------------------------------------------- 91/90: reaction activity

export type ReactionEvent = { key: string; from: string; emoji?: string; remove?: boolean; targetId: string; targetFromMe: boolean; targetText: string; at: string }
export type ReactionActivity = { from: string; emoji: string; targetId: string; targetFromMe: boolean; targetText: string; at: string }

/** Only reactions WhatsApp shows in the list: mine, or someone's reaction to my message. */
export function reactionCounts(e: Pick<ReactionEvent, 'from' | 'targetFromMe'>, myId: string | null): boolean {
  return (!!myId && e.from === myId) || e.targetFromMe
}

/**
 * The chat's latest reaction activity after `e`. A new reaction replaces the previous one; taking a
 * reaction back clears it only when it is the one shown. Older events never overwrite a newer one.
 */
export function nextReactionActivity(prev: ReactionActivity | undefined, e: ReactionEvent, myId: string | null): ReactionActivity | undefined {
  if (!reactionCounts(e, myId)) return prev
  if (e.remove || !e.emoji) {
    if (prev && prev.from === e.from && prev.targetId === e.targetId) return undefined
    return prev
  }
  if (prev && prev.at && e.at && e.at < prev.at) return prev
  return { from: e.from, emoji: e.emoji, targetId: e.targetId, targetFromMe: e.targetFromMe, targetText: e.targetText, at: e.at }
}

/** Show the reaction line instead of the last message? Only while nothing newer was sent in the chat. */
export function reactionShown(a: ReactionActivity | undefined, lastSentAt: string | null | undefined): a is ReactionActivity {
  if (!a || !a.at) return false
  return !lastSentAt || a.at >= lastSentAt
}

/** Shorten the quoted message ("hello there…"), one line. */
export function quoteOf(text: string, max = 40): string {
  const one = (text || '').replace(/\s+/g, ' ').trim()
  return one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one
}

export type ReactionWords = { you: string; youReacted: string; nameReacted: string }

/** "You reacted 👍 to “hello”" / "Neetha reacted ❤️ to “📷 Photo”". */
export function reactionPreview(a: ReactionActivity, myId: string | null, nameOf: (userId: string) => string, w: ReactionWords): string {
  const text = quoteOf(a.targetText)
  const tpl = a.from === myId ? w.youReacted : w.nameReacted
  return fill(tpl, { emoji: a.emoji, text, name: firstWord(nameOf(a.from)) })
}

/** Notification text: "Neetha reacted 👍 to your message: “hello”" (no quote when previews are off). */
export function reactionNotice(name: string, emoji: string, text: string | null, w: { withText: string; noText: string }): string {
  return text ? fill(w.withText, { name, emoji, text: quoteOf(text, 60) }) : fill(w.noText, { name, emoji })
}

function fill(tpl: string, v: Record<string, string>): string {
  return tpl.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? v[k] : m))
}

function firstWord(name: string): string {
  const n = (name || '').trim()
  if (/^\+?[\d\s()-]+$/.test(n)) return n // a phone number stays whole
  return n.split(/\s+/)[0] || n
}

// ---------------------------------------------------------------- 86: group member names

export type MemberName = { userId: string; saved?: string | null; profileName?: string | null; phone?: string | null }

/**
 * WhatsApp's group subtitle: names you saved first (A–Z), then everyone else by number (or their own
 * profile name, marked "~", while the number isn't known), "You" last.
 */
export function groupMemberLine(members: MemberName[], myId: string | null, you: string): string {
  const saved: string[] = []
  const others: string[] = []
  let meToo = false
  for (const m of members) {
    if (myId && m.userId === myId) { meToo = true; continue }
    const s = (m.saved ?? '').trim()
    if (s) { saved.push(s); continue }
    const phone = (m.phone ?? '').trim()
    const prof = (m.profileName ?? '').trim()
    if (phone) others.push(phone)
    else if (prof) others.push(`~${prof}`)
  }
  saved.sort((a, b) => a.localeCompare(b))
  others.sort((a, b) => a.localeCompare(b))
  return [...saved, ...others, ...(meToo ? [you] : [])].join(', ')
}

// ---------------------------------------------------------------- 3: the offline strip

export const SOCKET_DOWN_MS = 8000

/**
 * Offline when Android says there is no network at all — or when the phone has a network that can't
 * reach the internet (Wi-Fi without internet, data switched off by the carrier) AND ExiWave's own
 * connection has been down for a while. The internet check alone isn't trusted (it fails on some
 * mobile networks / Private DNS while ExiWave works), so the socket has to agree.
 */
export function shouldShowOffline(
  net: { isConnected?: boolean | null; isInternetReachable?: boolean | null } | null | undefined,
  socket: { started: boolean; connected: boolean; downSince: number | null } | null | undefined,
  now: number
): boolean {
  if (net && net.isConnected === false) return true
  if (!net || net.isInternetReachable !== false) return false
  if (!socket || !socket.started || socket.connected || socket.downSince === null) return false
  return now - socket.downSince >= SOCKET_DOWN_MS
}

// ---------------------------------------------------------------- 75: re-checking stale "not on ExiWave"

/**
 * Numbers last checked as NOT on ExiWave longer than `olderThanMs` ago, oldest first, at most `budget`.
 * Clearing their "checked" mark makes the next match ask the server again, so someone who joined
 * since shows "Message" instead of "Invite" (before, a miss was trusted for a whole week).
 */
export function staleMisses(checked: Record<string, number>, hits: Record<string, string>, now: number, olderThanMs: number, budget: number): string[] {
  if (budget <= 0) return []
  return Object.entries(checked)
    .filter(([d, at]) => !hits[d] && now - at > olderThanMs)
    .sort((a, b) => a[1] - b[1])
    .slice(0, budget)
    .map(([d]) => d)
}

/** Daily budget for forced re-checks (the server allows ~5,000 digests a day; normal syncs need the rest). */
export const RECHECK_DAILY_BUDGET = 2500
export function budgetLeft(used: { day: string; count: number } | null | undefined, today: string, cap = RECHECK_DAILY_BUDGET): number {
  if (!used || used.day !== today) return cap
  return Math.max(0, cap - used.count)
}

// ---------------------------------------------------------------- 79: New Chat people (all phone contacts)

export type OnPerson = { kind: 'on'; userId: string; name: string; phone: string | null; isContact: boolean }
export type InvitePerson = { kind: 'invite'; name: string; phone: string; saved?: boolean }

/**
 * Everyone for New Chat: phone contacts on ExiWave (Message), phone contacts who aren't (Invite), plus
 * ExiWave contacts added another way (username, a shared card) and numbers saved inside ExiWave.
 * One row per person; sorted by name; never yourself.
 */
export function buildPeople(input: {
  entries: { e164: string; name: string; digest: string }[]
  hits: Record<string, string>
  contacts: { userId: string; name: string }[]
  saved?: { name: string; phone: string; userId?: string | null }[]
  myId: string | null
}): { on: OnPerson[]; invite: InvitePerson[] } {
  const on = new Map<string, OnPerson>()
  const contactIds = new Set(input.contacts.map((c) => c.userId))
  const invite = new Map<string, InvitePerson>()
  for (const e of input.entries) {
    const userId = input.hits[e.digest]
    if (userId) {
      if (userId === input.myId || on.has(userId)) continue
      on.set(userId, { kind: 'on', userId, name: e.name || e.e164, phone: e.e164, isContact: contactIds.has(userId) })
    } else if (!invite.has(e.e164)) {
      invite.set(e.e164, { kind: 'invite', name: e.name || e.e164, phone: e.e164 })
    }
  }
  for (const c of input.contacts) {
    if (c.userId === input.myId || on.has(c.userId)) continue
    on.set(c.userId, { kind: 'on', userId: c.userId, name: c.name, phone: null, isContact: true })
  }
  for (const s of input.saved ?? []) {
    if (s.userId) {
      if (s.userId === input.myId || on.has(s.userId)) continue
      on.set(s.userId, { kind: 'on', userId: s.userId, name: s.name, phone: s.phone, isContact: contactIds.has(s.userId) })
    } else if (!invite.has(s.phone)) {
      invite.set(s.phone, { kind: 'invite', name: s.name, phone: s.phone, saved: true })
    }
  }
  // People without a name (resolved later on screen) go last, not first.
  const byName = (a: { name: string }, b: { name: string }) => (!a.name.trim() === !b.name.trim() ? a.name.localeCompare(b.name) : a.name.trim() ? -1 : 1)
  // A number that turned out to be on ExiWave never also shows under Invite.
  const onPhones = new Set([...on.values()].map((p) => p.phone).filter((p): p is string => !!p))
  return { on: [...on.values()].sort(byName), invite: [...invite.values()].filter((p) => !onPhones.has(p.phone)).sort(byName) }
}

/**
 * "Varun: " in front of another person's last message in a group row. Only the first name; nothing while the
 * name is still loading ("…") or missing — never "Unknown: " (seen on a phone, 1 Dec: a new group's member line
 * read "Unknown: Balaji Sir, Kavya, …").
 */
export function groupSenderPrefix(senderName: string | null | undefined): string {
  const first = (senderName ?? '').trim().split(/\s+/)[0] ?? ''
  if (!first || first === '…') return ''
  return `${first}: `
}
