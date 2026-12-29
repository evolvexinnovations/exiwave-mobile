import { ackChunks, ACK_REQUEST } from '../core/realtime/ackChunks'
import { apiGet, apiPost, apiPut } from '../core/http/client'
import { sendCheckingDevices } from '../features/chat/sealRegistry'
import type { SendResult, SyncResponse, DeliveryState, DisappearingView, ResyncResponse } from './types'
import { noteSent } from '../features/chat/convSeq'

/** 23 Dec: remember the number the server gave this message in its chat, so it is never mistaken for a gap. */
const noted = (r: SendResult): SendResult => { noteSent(r.conversationKey, r.convSeq); return r }

export const messagingApi = {
  sendDirect: (body: { recipientUserId: string; clientMessageId: string; contentType: string; header?: string; ciphertext: string; deviceCiphertexts?: Record<string, string>; ttlSeconds?: number }) =>
    sendCheckingDevices(body, (b, check) => apiPost<SendResult>('/messages/direct', b, check ? { headers: { 'X-Device-Check': '1' } } : undefined)).then(noted),
  sendGroup: (body: { groupId: string; clientMessageId: string; contentType: string; header?: string; ciphertext: string; deviceCiphertexts?: Record<string, string>; ttlSeconds?: number }) =>
    sendCheckingDevices(body, (b, check) => apiPost<SendResult>('/messages/group', b, check ? { headers: { 'X-Device-Check': '1' } } : undefined)).then(noted),
  sync: (limit = 100) => apiGet<SyncResponse>('/messages/sync', { params: { limit } }),
  /** 23 Dec: this device's messages in one chat after a number (gap repair). */
  resync: (conversation: string, afterSeq: number, limit = 100) => apiGet<ResyncResponse>('/messages/resync', { params: { conversation, afterSeq, limit } }),
  // 28 Dec: the server takes at most 500 acks per request (@Size(max = 500)) and refused larger ones whole, so the
  // server kept re-sending those messages. Sent in requests of up to 500.
  ack: async (acks: { envelopeId: string; state: DeliveryState }[]) => {
    let applied = 0
    for (const part of ackChunks(acks, ACK_REQUEST)) applied += (await apiPost<{ applied: number }>('/messages/ack', { acks: part })).applied ?? 0
    return { applied }
  },
  /** TC-258: the chat's disappearing timer, kept by the server. */
  getDisappearing: (q: { peerId?: string; groupId?: string }) => apiGet<DisappearingView>('/messages/disappearing', { params: q }),
  setDisappearing: (body: { peerId?: string; groupId?: string; ttlSeconds: number }) => apiPut<DisappearingView>('/messages/disappearing', body),
  /** 13 Dec: a whole group's key bundles in one request (people you may not reach come back in `denied`). */
  keysMany: (userIds: string[]) => apiPost<{ users: { userId: string; devices: { deviceId: string; identityKey: string; signedPrekey: string; oneTimePrekey: string | null; keyVersion: number }[] }[]; denied: string[] }>('/messages/keys', { userIds }),
  keys: (userId: string) => apiGet<{ userId: string; devices: { deviceId: string; identityKey: string; signedPrekey: string; oneTimePrekey: string | null; keyVersion: number }[] }>(`/messages/keys/${userId}`)
}
