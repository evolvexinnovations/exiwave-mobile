/**
 * 12 Dec (owner): which unreadable messages to ask their senders for again when a chat opens - other people's,
 * not deleted, from the last 14 days, not already asked this session, the newest few.
 */
export const ASK_AGAIN_WINDOW_MS = 14 * 24 * 3600_000
export interface AskAgainMsg { id: string; undecryptable?: boolean; fromMe: boolean; deleted?: boolean; senderId: string; sentAt: string }
export function unreadableToAskAgain<M extends AskAgainMsg>(msgs: readonly M[], asked: ReadonlySet<string>, now: number, max = 30): M[] {
  return msgs
    .filter((m) => !!m.undecryptable && !m.fromMe && !m.deleted && !!m.senderId && !asked.has(m.id) && now - new Date(m.sentAt).getTime() < ASK_AGAIN_WINDOW_MS)
    .slice(-max)
}
