/**
 * 3 Dec — "first originator" of forwarded messages. The message stays end-to-end encrypted; before a forward is
 * sent, the app tells the server only who the message came from (someone the server already relayed it from) and
 * receives an opaque origin id, which then travels inside the encrypted message. Recipients still see only
 * "Forwarded" / "Forwarded many times"; super admins can look the origin up (with a reason, audited).
 */
export type ForwardTraceRequest = {
  clientMessageId: string
  toUserId?: string
  toGroupId?: string
  originId?: string
  originUserId?: string
  sourceMessageId?: string
  hops: number
}

const SAFE_ID = /[^A-Za-z0-9._:-]/g

export function forwardTraceRequest(
  msg: { id: string; fromMe: boolean; senderId: string; body: { forwarded?: boolean; forwardScore?: number; forwardOrigin?: string } },
  myId: string,
  target: { kind: 'direct' | 'group'; id: string },
  clientMessageId: string,
  hops: number
): ForwardTraceRequest | null {
  if (!myId || !target.id) return null
  const to = target.kind === 'group' ? { toGroupId: target.id } : { toUserId: target.id }
  const origin = msg.body.forwardOrigin && /^[0-9a-f-]{36}$/i.test(msg.body.forwardOrigin) ? msg.body.forwardOrigin : null
  if (origin) return { clientMessageId, ...to, originId: origin, hops }
  // First forward (or one from an older app without an origin): it started with whoever sent it to me — or me.
  const originUserId = msg.fromMe ? myId : msg.senderId
  const sourceMessageId = msg.id.replace(SAFE_ID, '').slice(0, 64)
  if (!originUserId || !sourceMessageId) return null
  return { clientMessageId, ...to, originUserId, sourceMessageId, hops }
}
