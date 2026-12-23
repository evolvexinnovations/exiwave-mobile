import { apiGet, apiPost, apiPut } from '../core/http/client'
import { sendCheckingDevices } from '../features/chat/sealRegistry'
import type { SendResult, SyncResponse, DeliveryState, DisappearingView } from './types'

export const messagingApi = {
  sendDirect: (body: { recipientUserId: string; clientMessageId: string; contentType: string; header?: string; ciphertext: string; deviceCiphertexts?: Record<string, string>; ttlSeconds?: number }) =>
    sendCheckingDevices(body, (b, check) => apiPost<SendResult>('/messages/direct', b, check ? { headers: { 'X-Device-Check': '1' } } : undefined)),
  sendGroup: (body: { groupId: string; clientMessageId: string; contentType: string; header?: string; ciphertext: string; deviceCiphertexts?: Record<string, string>; ttlSeconds?: number }) =>
    sendCheckingDevices(body, (b, check) => apiPost<SendResult>('/messages/group', b, check ? { headers: { 'X-Device-Check': '1' } } : undefined)),
  sync: (limit = 100) => apiGet<SyncResponse>('/messages/sync', { params: { limit } }),
  ack: (acks: { envelopeId: string; state: DeliveryState }[]) => apiPost<{ applied: number }>('/messages/ack', { acks }),
  /** TC-258: the chat's disappearing timer, kept by the server. */
  getDisappearing: (q: { peerId?: string; groupId?: string }) => apiGet<DisappearingView>('/messages/disappearing', { params: q }),
  setDisappearing: (body: { peerId?: string; groupId?: string; ttlSeconds: number }) => apiPut<DisappearingView>('/messages/disappearing', body),
  /** 13 Dec: a whole group's key bundles in one request (people you may not reach come back in `denied`). */
  keysMany: (userIds: string[]) => apiPost<{ users: { userId: string; devices: { deviceId: string; identityKey: string; signedPrekey: string; oneTimePrekey: string | null; keyVersion: number }[] }[]; denied: string[] }>('/messages/keys', { userIds }),
  keys: (userId: string) => apiGet<{ userId: string; devices: { deviceId: string; identityKey: string; signedPrekey: string; oneTimePrekey: string | null; keyVersion: number }[] }>(`/messages/keys/${userId}`)
}
