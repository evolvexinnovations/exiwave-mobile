import { apiGet, apiPatch, apiDelete, apiPost, apiPut } from '../core/http/client'
import type { DeviceView, SessionView } from './types'

export const devicesApi = {
  list: () => apiGet<DeviceView[]>('/devices'),
  rename: (id: string, name: string) => apiPatch<DeviceView>(`/devices/${id}`, { name }),
  revoke: (id: string) => apiDelete<void>(`/devices/${id}`),
  publishKeys: (body: { identityKey: string; signedPrekey: string; oneTimePrekeys?: string[] }) => apiPut<DeviceView>('/devices/me/keys', body)
}

export const sessionsApi = {
  list: () => apiGet<{ sessions: SessionView[] }>('/auth/sessions'),
  revoke: (id: string) => apiDelete<void>(`/auth/sessions/${id}`),
  revokeOthers: () => apiPost<void>('/auth/sessions/revoke-others')
}
