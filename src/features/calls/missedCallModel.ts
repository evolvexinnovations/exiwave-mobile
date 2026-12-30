/**
 * Missed-call message (WhatsApp): when MY outgoing 1:1 call ends without being answered, the end
 * screen offers "Leave a voice message" / "Leave a video message".
 *
 * They open the chat with `?compose=voice` (voice-note recorder) or `?compose=videonote` (round video
 * note camera). The chat screen may handle that param; if it doesn't, the chat simply opens.
 */
const UNANSWERED_OUTGOING = new Set(['TIMEOUT', 'DECLINED', 'BUSY', 'NO_ANSWER', 'UNAVAILABLE'])

export function canLeaveMessage(input: { outgoing: boolean; isGroup: boolean; endReason: string | null | undefined; connected: boolean }): boolean {
  if (!input.outgoing || input.isGroup || input.connected) return false
  return !!input.endReason && UNANSWERED_OUTGOING.has(input.endReason)
}

export type ComposeMode = 'voice' | 'videonote'

/** Route params for opening the 1:1 chat ready to record. */
export function composeRoute(peerId: string, mode: ComposeMode): { pathname: '/chat/[id]'; params: { id: string; kind: 'direct'; compose: ComposeMode } } {
  return { pathname: '/chat/[id]', params: { id: peerId, kind: 'direct', compose: mode } }
}

/** How long the end screen stays when it offers a message (vs. the usual short "no answer"). */
// 30 Dec (owner: "Call declined" didn't go back): 4 s, then back to where you were; End closes it at once.
export const LEAVE_MESSAGE_SCREEN_MS = 4000
