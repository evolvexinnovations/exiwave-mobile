import { apiGet, apiPost, apiPatch, apiDelete } from '../core/http/client'

/**
 * 3 Dec: scheduled messages. The phone encrypts exactly like a normal send; the server keeps the sealed request
 * and sends it at sendAt. NEEDS_PHONE = the recipient's devices or keys changed, so the phone must send it itself.
 */
export type ScheduledStatus = 'SCHEDULED' | 'SENDING' | 'SENT' | 'CANCELLED' | 'FAILED' | 'NEEDS_PHONE'
export type ScheduledView = { id: string; kind: 'DIRECT' | 'GROUP'; targetId: string; clientMessageId: string; sendAt: string; status: ScheduledStatus;
  failureReason: string | null; envelopeId: string | null; sentAt: string | null; createdAt: string; fromThisDevice: boolean }
type Sealed = { clientMessageId: string; contentType: string; ciphertext: string; deviceCiphertexts: Record<string, string> }

export const scheduledApi = {
  schedule: (sendAt: string, req: { direct: Sealed & { recipientUserId: string } } | { group: Sealed & { groupId: string } }) =>
    apiPost<ScheduledView>('/messages/scheduled', { sendAt, ...req }),
  list: () => apiGet<ScheduledView[]>('/messages/scheduled'),
  cancel: (id: string) => apiDelete<void>(`/messages/scheduled/${id}`),
  reschedule: (id: string, sendAt: string) => apiPatch<ScheduledView>(`/messages/scheduled/${id}`, { sendAt }),
  sentByPhone: (id: string, envelopeId: string) => apiPost<ScheduledView>(`/messages/scheduled/${id}/sent`, { envelopeId })
}
