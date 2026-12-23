import { apiPost, apiDelete } from '../core/http/client'
import type { LiveKitAccess } from './types'

/**
 * Chat transfer between two phones of the same account (/api/v1/chat-transfer). TC-301: Wave file sharing is gone;
 * until the server with /chat-transfer is deployed, the old /wave path (transfer only) is used as a fallback.
 */
type Start = { code: string; expiresAt: string; livekit: LiveKitAccess }
type Join = { fileName: string; size: number; senderId: string; livekit: LiveKitAccess }
const notThere = (e: unknown) => { const s = (e as { status?: number | null })?.status; return s === 404 || s === 405 }

export const chatTransferApi = {
  start: (size: number): Promise<Start> => apiPost<Start>('/chat-transfer', { size })
    .catch((e) => { if (notThere(e)) return apiPost<Start>('/wave', { fileName: 'chats.bin', size, transfer: true }); throw e }),
  join: (code: string): Promise<Join> => apiPost<Join>('/chat-transfer/join', { code })
    .catch((e) => { if (notThere(e)) return apiPost<Join>('/wave/join', { code }); throw e }),
  end: (code: string) => apiDelete<void>(`/chat-transfer/${code}`)
}
