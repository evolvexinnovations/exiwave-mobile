/**
 * The last few messages the reported person sent, to attach to a report — only when the reporter turns the
 * switch on (chats are end-to-end encrypted, so this is the only way ExiWave's reviewers can see content).
 */
export const EVIDENCE_COUNT = 5

type Msg = { fromMe: boolean; senderId: string; sentAt: string; deleted?: boolean; undecryptable?: boolean; body: { text?: string; forwarded?: boolean } }

export function reportEvidence(messages: readonly Msg[], peerId: string, n = EVIDENCE_COUNT): string[] {
  return messages
    .filter((m) => !m.fromMe && m.senderId === peerId && !m.deleted && !m.undecryptable && !!m.body.text?.trim())
    .sort((a, b) => a.sentAt.localeCompare(b.sentAt))
    .slice(-n)
    .map((m) => `[${m.sentAt.slice(0, 16).replace('T', ' ')}]${m.body.forwarded ? ' (forwarded)' : ''} ${m.body.text!.trim()}`)
}

/** What is sent: newest last, at most 4,000 characters (the server's limit), cut on a line. */
export function evidenceText(lines: readonly string[], max = 4000): string {
  let out = ''
  for (const l of lines) {
    const next = out ? out + '\n' + l : l
    if (next.length > max) break
    out = next
  }
  return out || (lines[lines.length - 1] ?? '').slice(0, max)
}
