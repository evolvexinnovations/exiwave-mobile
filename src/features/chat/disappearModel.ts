// Pure (no React Native): server-owned disappearing messages (TC-258).
//
// Root cause of the QA failure: the timer lived only on the phones (an encrypted "timer" message between them) and
// each phone deleted messages itself, so nothing disappeared while a phone was off or the app closed, the server
// kept handing messages out, and a direct chat had no menu entry at all. Now the server stores the timer per chat,
// stamps every message with the moment it disappears (`disappearAt`), stops returning it after that, and tells
// everyone in the chat about each change with a dated event. Phones only mirror that.

/** The system envelope the server sends to everyone in the chat when the timer changes. */
export const CHAT_TIMER = 'chat-timer'
/** The choices the server accepts (off, 24 hours, 7 days, 30 days). */
export const SERVER_TTLS = [0, 86_400, 604_800, 2_592_000] as const

export interface TimerEvent {
  eventId: string
  conversationType: 'DIRECT' | 'GROUP'
  groupId: string | null
  /** For a direct chat: the OTHER person, from the receiving phone's point of view. */
  peerId: string | null
  by: string
  ttlSeconds: number
  previous: number
  at: string
}

/** Read the server's event; anything malformed is ignored (never shown as a line). */
export function parseTimerEvent(json: string): TimerEvent | null {
  let o: Record<string, unknown>
  try { o = JSON.parse(json) as Record<string, unknown> } catch { return null }
  if (!o || typeof o !== 'object') return null
  const ttl = o.ttlSeconds, by = o.by, at = o.at
  if (typeof ttl !== 'number' || !(SERVER_TTLS as readonly number[]).includes(ttl)) return null
  if (typeof by !== 'string' || !by || typeof at !== 'string' || Number.isNaN(Date.parse(at))) return null
  const type = o.conversationType === 'GROUP' ? 'GROUP' : 'DIRECT'
  const groupId = typeof o.groupId === 'string' ? o.groupId : null
  const peerId = typeof o.peerId === 'string' ? o.peerId : null
  if (type === 'GROUP' ? !groupId : !peerId) return null
  return {
    eventId: typeof o.eventId === 'string' ? o.eventId : '', conversationType: type, groupId, peerId, by, ttlSeconds: ttl,
    previous: typeof o.previous === 'number' ? o.previous : 0, at
  }
}

/**
 * One id per change, the same on the phone that made it (from the server's answer) and on every phone that hears
 * the event — so the line is never shown twice. The server's time is rounded to the second for this.
 */
export function timerLineId(by: string, ttl: number, at: string): string {
  return `dmt:${by}:${ttl}:${Math.floor(Date.parse(at) / 1000)}`
}

/** The server doesn't know about timers yet (older deployment): fall back to the phones agreeing among themselves. */
export function serverLacksTimers(e: unknown): boolean {
  const status = (e as { status?: number | null })?.status
  return status === 404 || status === 405 || status === 501
}

/** When a message disappears: the server's stamp if it has one, otherwise its own timer counted from sending. */
export function disappearsAt(m: { sentAt: string; disappearAt?: string | null; body: { ttlSeconds?: number } }): number | null {
  if (m.disappearAt) {
    const t = Date.parse(m.disappearAt)
    if (!Number.isNaN(t)) return t
  }
  const ttl = m.body.ttlSeconds
  if (!ttl || ttl <= 0) return null
  const sent = Date.parse(m.sentAt)
  return Number.isNaN(sent) ? null : sent + ttl * 1000
}

/** Which line text to use: the person who changed it, and whether it went on, off or to another length. */
export type DmLineKey = 'c30.dm.youOn' | 'c30.dm.nameOn' | 'c30.dm.youOff' | 'c30.dm.nameOff' | 'c30.dm.youChanged' | 'c30.dm.nameChanged'
export function dmLineKey(prev: number, ttl: number, fromMe: boolean): DmLineKey {
  if (ttl <= 0) return fromMe ? 'c30.dm.youOff' : 'c30.dm.nameOff'
  if (prev > 0) return fromMe ? 'c30.dm.youChanged' : 'c30.dm.nameChanged'
  return fromMe ? 'c30.dm.youOn' : 'c30.dm.nameOn'
}

/** "30 November 2026" and "4:30 PM" in the app's language, from the server's time of the change. */
export function lineDateTime(at: string, locale: string): { date: string; time: string } | null {
  const d = new Date(at)
  if (Number.isNaN(d.getTime())) return null
  try {
    return {
      date: d.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' }),
      time: d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
    }
  } catch {
    return { date: d.toDateString(), time: `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }
  }
}
