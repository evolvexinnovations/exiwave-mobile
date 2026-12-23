import { useMessageStore, type ChatMessage } from '../chat/messageStore'
import { sealForUsers, forgetDevices, E2EE_MARKER } from '../chat/secureSend'
import { messagingApi } from '../../modules/messaging'
import { newClientMessageId, type MessageBody } from '../../core/crypto/envelope'
import { useAuthStore } from '../../core/auth/authStore'
import { statusMentionBody } from './mentionsModel'

/**
 * Tell each person mentioned in a status, with a normal end-to-end encrypted 1:1 message
 * (contract §8): body {kind:'statusMention', statusId, text}. Recipients get the usual message
 * notification. The message store's send functions only build fixed body shapes (and must not be
 * edited here), so this seals the body the same way sendDirect does and adds the local copy to
 * the store (which persists it).
 *
 * MessageBody has no `statusMention` kind / `statusId` field in envelope.ts yet: they are added on
 * this side only (cast), see StatusMentionBody.
 */
export async function sendStatusMentions(statusId: string, mentions: string[]): Promise<{ sent: number; failed: number }> {
  let sent = 0, failed = 0
  for (const peer of mentions) {
    try { await sendOne(peer, statusId); sent++ } catch { failed++ }
  }
  return { sent, failed }
}

async function sendOne(peer: string, statusId: string): Promise<void> {
  const myId = useAuthStore.getState().userId ?? 'me'
  const key = `direct:${peer}`
  const cid = newClientMessageId()
  const body = statusMentionBody(statusId, peer, new Date().toISOString()) as unknown as MessageBody
  const local: ChatMessage = { id: cid, envelopeId: null, conversationKey: key, fromMe: true, senderId: myId, body, sentAt: body.sentAt, state: 'sending' }
  const patch = (p: Partial<ChatMessage>) => useMessageStore.setState((s) => ({ byConversation: { ...s.byConversation, [key]: (s.byConversation[key] ?? []).map((m) => (m.id === cid ? { ...m, ...p } : m)) } }))
  useMessageStore.setState((s) => ({ byConversation: { ...s.byConversation, [key]: [...(s.byConversation[key] ?? []), local] } }))
  try {
    forgetDevices(peer)
    const deviceCiphertexts = await sealForUsers([peer, myId], JSON.stringify(body))
    const res = await messagingApi.sendDirect({ recipientUserId: peer, clientMessageId: cid, contentType: 'text', ciphertext: E2EE_MARKER, deviceCiphertexts })
    patch({ envelopeId: res.envelopeId, state: 'sent' })
  } catch (e) {
    patch({ state: 'failed' })
    throw e
  }
}
