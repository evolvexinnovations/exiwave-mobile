import { apiPost } from '../core/http/client'

/** Device-linking: the phone (primary device) approves a web login it scanned or whose code it typed. */
export const linkApi = {
  approve: (body: { linkId?: string; nonce?: string; code?: string }) =>
    apiPost<{ status: string; deviceName: string; deviceId?: string }>('/link/approve', body)
}
