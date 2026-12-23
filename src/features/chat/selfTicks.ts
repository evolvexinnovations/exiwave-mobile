/**
 * 2 Dec: "Message yourself" — you are the reader, so a message there is seen as soon as it is sent:
 * show the blue ✓✓ (like WhatsApp), not a grey ✓ that never turns blue.
 */
export const isSelfChatKey = (key: string | null | undefined, myId: string | null | undefined) => !!myId && !!key && key === `direct:${myId}`

export function selfChatState<S extends string>(key: string | null | undefined, myId: string | null | undefined, state: S): S | 'read' {
  return isSelfChatKey(key, myId) && (state === 'sent' || state === 'delivered') ? 'read' : state
}
