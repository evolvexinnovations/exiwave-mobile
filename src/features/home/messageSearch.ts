import type { ChatMessage } from '../chat/messageStore'

/**
 * 3 Dec (phone test): home search found only chat names and each chat's LAST message — "poll" found nothing
 * although a message said "Test poll". Like WhatsApp, search now also lists matching messages from every chat
 * (newest first). Text, captions, file names and poll questions are searched; deleted, undecryptable and
 * locked-chat messages never are.
 */
export type MessageHit = { key: string; msg: ChatMessage }

export function searchableText(m: ChatMessage): string {
  const b = m.body as ChatMessage['body'] & { poll?: { question?: string } }
  return [b.text, b.fileName, b.poll?.question].filter(Boolean).join(' ')
}

export function searchMessages(byConversation: Record<string, ChatMessage[]>, query: string, hiddenKeys: readonly string[] = [], limit = 30): MessageHit[] {
  const q = query.trim().toLowerCase()
  if (q.length < 2) return []
  const out: MessageHit[] = []
  for (const [key, list] of Object.entries(byConversation)) {
    if (hiddenKeys.includes(key)) continue
    for (const msg of list ?? []) {
      if (msg.deleted || msg.undecryptable) continue
      if (searchableText(msg).toLowerCase().includes(q)) out.push({ key, msg })
    }
  }
  return out.sort((a, b) => b.msg.sentAt.localeCompare(a.msg.sentAt)).slice(0, limit)
}

/** Words that find "Message yourself" in search, whatever name the account has. */
export function selfSearchWords(you: string, messageYourself: string): string {
  return `${you} ${messageYourself}`.toLowerCase()
}

/**
 * 6 Dec (owner: "when I search 'you' my chat should come"): does this search mean me? Typing the start of
 * "you", "me", "Me (You)", "Message yourself" (in the app's language) or my own name finds my own chat — first.
 */
export function searchMeansMe(query: string, words: readonly (string | null | undefined)[]): boolean {
  const q = query.trim().toLocaleLowerCase()
  if (q.length < 2) return false
  for (const w of words) {
    const t = (w ?? '').trim().toLocaleLowerCase()
    if (!t) continue
    if (t.startsWith(q) || t.split(/[\s()·]+/).some((part) => part.length > 0 && part.startsWith(q))) return true
  }
  return false
}
