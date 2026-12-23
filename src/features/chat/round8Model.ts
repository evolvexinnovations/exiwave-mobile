import { disappearsAt } from './disappearModel'
/**
 * Round 8 chat helpers that need no React or native modules (unit-tested in test/round8chat.test.ts):
 * keep-in-chat expiry, the default message timer, message reminder times, search by date, the
 * "Summarise unread" input, notification reply routing and self-chat naming.
 */

// ---------------------------------------------------------------- keep in chat / disappearing

/** Should the disappearing-message sweep remove this message now? Kept messages never go. */
export function shouldSweep(m: { sentAt: string; kept?: boolean; disappearAt?: string | null; body: { ttlSeconds?: number } }, now: number): boolean {
  if (m.kept) return false
  // TC-258: the server's stamp (when it accepted the message) wins over the phone's own count.
  const at = disappearsAt(m)
  return at !== null && at <= now
}

/** "Keep in chat" is offered only where something can disappear: the chat has a timer or the message has one. */
export function canKeep(m: { deleted?: boolean; undecryptable?: boolean; body: { ttlSeconds?: number; kind?: string } }, chatTtl: number): boolean {
  if (m.deleted || m.undecryptable || m.body.kind === 'system') return false
  return chatTtl > 0 || (m.body.ttlSeconds ?? 0) > 0
}

// ---------------------------------------------------------------- default message timer

export const DEFAULT_TIMER_OPTIONS = [0, 24 * 3600, 7 * 24 * 3600, 90 * 24 * 3600] as const

export function isDefaultTimerOption(s: number): boolean {
  return (DEFAULT_TIMER_OPTIONS as readonly number[]).includes(s)
}

/** A brand-new chat (nothing in it yet, no timer of its own) starts with the default timer. */
export function shouldApplyDefaultTimer(existingMessages: number, chatTtl: number | undefined, defaultTimer: number): boolean {
  return defaultTimer > 0 && existingMessages === 0 && !chatTtl
}

// ---------------------------------------------------------------- message reminders

export type ReminderPreset = '1h' | 'tonight' | 'tomorrow'

/** "In 1 hour", "Tonight 8 PM" (only before 7 PM), "Tomorrow 9 AM", in the phone's local time. */
export function reminderPresets(now: Date): { key: ReminderPreset; at: Date }[] {
  const out: { key: ReminderPreset; at: Date }[] = [{ key: '1h', at: new Date(now.getTime() + 3_600_000) }]
  const tonight = new Date(now); tonight.setHours(20, 0, 0, 0)
  if (tonight.getTime() - now.getTime() >= 3_600_000) out.push({ key: 'tonight', at: tonight })
  const tomorrow = new Date(now); tomorrow.setDate(tomorrow.getDate() + 1); tomorrow.setHours(9, 0, 0, 0)
  out.push({ key: 'tomorrow', at: tomorrow })
  return out
}

/** A custom reminder must be at least a minute ahead and within a year. */
export function validReminderTime(at: Date, now: number): boolean {
  const t = at.getTime()
  return !Number.isNaN(t) && t > now + 60_000 && t < now + 366 * 24 * 3_600_000
}

/** Combine a picked date and a picked time (local) into one moment. */
export function combineDateTime(date: Date, time: Date): Date {
  const d = new Date(date)
  d.setHours(time.getHours(), time.getMinutes(), 0, 0)
  return d
}

// ---------------------------------------------------------------- search by date

/** The first message sent on or after the start of `day` (local), or null if there is none. Expects time order. */
export function firstOnOrAfter(messages: { id: string; sentAt: string; body?: { kind?: string } }[], day: Date): string | null {
  const start = new Date(day); start.setHours(0, 0, 0, 0)
  const t = start.getTime()
  for (const m of messages) {
    const at = Date.parse(m.sentAt)
    if (!Number.isNaN(at) && at >= t) return m.id
  }
  return null
}

// ---------------------------------------------------------------- summarise unread

export const SUMMARY_MIN_UNREAD = 10
export const SUMMARY_MAX_ITEMS = 200
export const SUMMARY_MAX_CHARS = 20_000

export function shouldOfferSummary(unread: number, privacyOn: boolean): boolean {
  return !privacyOn && unread >= SUMMARY_MIN_UNREAD
}

export type SummaryItem = { from: string; text: string; at: string }

/**
 * The request body for POST /assistant/summarize: the newest unread messages that have text, oldest
 * first, at most 200 items and 20,000 characters in total (contract §1).
 */
export function buildSummaryInput(
  msgs: { senderId: string; sentAt: string; deleted?: boolean; undecryptable?: boolean; body: { text?: string; kind?: string; viewOnce?: boolean } }[],
  nameOf: (userId: string) => string
): SummaryItem[] {
  const usable = msgs.filter((m) => !m.deleted && !m.undecryptable && !m.body.viewOnce && m.body.kind !== 'system' && !!m.body.text?.trim())
  const items: SummaryItem[] = []
  let total = 0
  for (let i = usable.length - 1; i >= 0 && items.length < SUMMARY_MAX_ITEMS; i--) {
    const m = usable[i]
    const from = nameOf(m.senderId).slice(0, 80)
    let text = m.body.text!.trim()
    const room = SUMMARY_MAX_CHARS - total - from.length
    if (room <= 0) break
    if (text.length > room) text = text.slice(0, room)
    total += text.length + from.length
    items.push({ from, text, at: m.sentAt })
  }
  return items.reverse()
}

/** The language to ask for: the app language when it's one we know, else English. */
export function summaryLang(appLang: string | undefined): 'en' | 'te' | 'ta' | 'hi' {
  return appLang === 'te' || appLang === 'ta' || appLang === 'hi' ? appLang : 'en'
}

// ---------------------------------------------------------------- notification actions

export const CHAT_CATEGORY = 'chat-message'
export const ACTION_REPLY = 'reply'
export const ACTION_READ = 'mark-read'

/** Which chat a message notification belongs to (from its data). */
export function chatKeyFromNotification(data: { type?: string; senderId?: string; groupId?: string } | null | undefined): string | null {
  if (!data || data.type !== 'message.new') return null
  if (data.groupId) return `group:${data.groupId}`
  if (data.senderId) return `direct:${data.senderId}`
  return null
}

export type ChatAction = { kind: 'reply'; key: string; text: string } | { kind: 'read'; key: string } | null

/** Turn a notification response into what to do (null = a normal tap; let the app open). */
export function parseChatAction(actionIdentifier: string, userText: string | undefined, data: { type?: string; senderId?: string; groupId?: string } | null | undefined): ChatAction {
  const key = chatKeyFromNotification(data)
  if (!key) return null
  if (actionIdentifier === ACTION_READ) return { kind: 'read', key }
  if (actionIdentifier === ACTION_REPLY) {
    const text = (userText ?? '').trim()
    return text ? { kind: 'reply', key, text: text.slice(0, 4096) } : { kind: 'read', key }
  }
  return null
}

/** Split a chat key into the route params of /chat/[id]. */
export function routeOfKey(key: string): { id: string; kind: 'direct' | 'group' } | null {
  const i = key.indexOf(':')
  if (i <= 0) return null
  const kind = key.slice(0, i)
  const id = key.slice(i + 1)
  if (!id || (kind !== 'direct' && kind !== 'group')) return null
  return { id, kind }
}

// ---------------------------------------------------------------- message yourself

/** "Ravi (You)"; falls back to the bare "(You)" label when your name isn't known yet. */
export function selfChatLabel(myName: string | null | undefined, youLabel: string): string {
  const n = (myName ?? '').trim()
  return n ? `${n} (${youLabel})` : youLabel
}

// ---------------------------------------------------------------- voice transcripts

/** Join the final results the recogniser hands back (it may return several) into one transcript. */
export function joinTranscript(parts: string[]): string {
  return parts.map((p) => p.trim()).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
}

/** Map a recogniser error to what the person sees. */
export function transcriptErrorKind(code: string | undefined): 'unsupported' | 'empty' | 'failed' | 'denied' {
  if (code === 'not-allowed') return 'denied'
  if (code === 'audio-capture' || code === 'language-not-supported' || code === 'service-not-allowed') return 'unsupported'
  if (code === 'no-speech' || code === 'speech-timeout') return 'empty'
  return 'failed'
}

// ---------------------------------------------------------------- video notes

export const VIDEO_NOTE_MAX_SECONDS = 60
