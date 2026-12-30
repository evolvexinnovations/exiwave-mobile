/**
 * Status mentions (contract §8). A status carries `mentions: [userId]` (max 10) inside its payload; the
 * poster's phone also sends each mentioned person a normal end-to-end encrypted 1:1 message
 *   {kind:'statusMention', statusId, text: 'mentioned you in their status'}
 * which the recipient's chat shows and can open (route: /status/view?author=<poster>&statusId=<id>).
 * Pure helpers (unit-tested).
 */
export const MAX_MENTIONS = 10
export const STATUS_MENTION_TEXT = 'mentioned you in their status'

/** Tap a contact in the picker: add or remove; refuses an 11th person. */
export function toggleMention(list: string[], id: string): { list: string[]; refused: boolean } {
  if (list.includes(id)) return { list: list.filter((x) => x !== id), refused: false }
  if (list.length >= MAX_MENTIONS) return { list, refused: true }
  return { list: [...list, id], refused: false }
}

/** Clean list for the status payload: unique, never yourself, at most 10. */
export function normalizeMentions(ids: string[] | undefined | null, myId?: string | null): string[] {
  const out: string[] = []
  for (const id of ids ?? []) {
    if (!id || id === myId || out.includes(id)) continue
    out.push(id)
    if (out.length === MAX_MENTIONS) break
  }
  return out
}

export type StatusMentionBody = { kind: 'statusMention'; statusId: string; text: string; sentAt: string; to: string }

export function statusMentionBody(statusId: string, to: string, sentAt: string): StatusMentionBody {
  return { kind: 'statusMention', statusId, text: STATUS_MENTION_TEXT, sentAt, to }
}

export function isMentioned(mentions: unknown, myId: string | null | undefined): boolean {
  return !!myId && Array.isArray(mentions) && mentions.includes(myId)
}

/** "@Asha, @Ravi +2" for the composer / viewer line. */
export function mentionLine(names: string[], shown = 3): string {
  const head = names.slice(0, shown).map((n) => `@${n}`).join(', ')
  return names.length > shown ? `${head} +${names.length - shown}` : head
}
