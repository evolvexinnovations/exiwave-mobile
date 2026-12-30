/**
 * 12 Dec (owner): Exi Assistant "Clear this prompt" vs "Clear chat".
 *
 * The conversation is a flat list of turns on this phone. A *prompt* (exchange) is one question of yours plus every
 * Exi turn that answers it, up to your next question. Exi turns before your first question (e.g. a restored greeting)
 * form an exchange of their own with no prompt. Each new question gets an exchange id that is also sent to the server,
 * which tags its history copy with it - so clearing removes exactly those turns there too. Older turns have no id;
 * clearing them only affects this phone.
 */
export interface ConvTurn { id: string; from: 'me' | 'exi'; text: string; exchangeId?: string }

export interface Exchange {
  /** Id of the exchange's first turn (stable while the list doesn't change above it). */
  key: string
  turnIds: string[]
  /** Your question, or null for leading Exi-only turns. */
  promptText: string | null
  /** The server's id for this exchange, when the turns carry one. */
  serverId: string | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isExchangeId = (s: string | undefined | null): s is string => !!s && UUID.test(s)

export function exchangesOf(turns: readonly ConvTurn[]): Exchange[] {
  const out: Exchange[] = []
  let cur: Exchange | null = null
  for (const tn of turns) {
    if (tn.from === 'me' || !cur) {
      cur = { key: tn.id, turnIds: [], promptText: tn.from === 'me' ? tn.text : null, serverId: null }
      out.push(cur)
    }
    cur.turnIds.push(tn.id)
    if (!cur.serverId && isExchangeId(tn.exchangeId)) cur.serverId = tn.exchangeId
  }
  return out
}

/** The exchange a turn belongs to. */
export function exchangeOfTurn(turns: readonly ConvTurn[], turnId: string): Exchange | undefined {
  return exchangesOf(turns).find((e) => e.turnIds.includes(turnId))
}

/** What "Clear this prompt" acts on: the selected exchange, else your most recent question (else the last exchange). */
export function clearTarget(turns: readonly ConvTurn[], selectedKey: string | null): Exchange | undefined {
  const all = exchangesOf(turns)
  if (selectedKey) { const sel = all.find((e) => e.key === selectedKey); if (sel) return sel }
  for (let i = all.length - 1; i >= 0; i--) if (all[i].promptText !== null) return all[i]
  return all[all.length - 1]
}

/** The turns without this exchange - every other turn untouched, in order. */
export function withoutExchange<T extends ConvTurn>(turns: readonly T[], ex: Exchange): T[] {
  const drop = new Set(ex.turnIds)
  return turns.filter((tn) => !drop.has(tn.id))
}

/** Server ids of these exchanges (unique, valid only). */
export function serverIdsOf(exchanges: readonly Exchange[]): string[] {
  return [...new Set(exchanges.map((e) => e.serverId).filter(isExchangeId))]
}

/** A one-line preview of a prompt for the confirmation dialog. */
export function promptPreview(text: string | null, max = 80): string {
  const s = (text ?? '').replace(/\s+/g, ' ').trim()
  return s.length > max ? `${s.slice(0, max - 1)}…` : s
}
